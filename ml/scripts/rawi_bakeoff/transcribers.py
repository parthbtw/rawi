"""One wrapper per model family. Each takes 16 kHz mono audio and returns text.

The models are used unchanged, with their default decoding. The only setting
passed is the language, because every clip is Emirati Arabic:

- Whisper and the Cohere models are told the language is Arabic.
- OpenAI gpt-transcribe gets Arabic and English as hints, its documented way
  to handle speech that mixes the two.
- Gemini 3.5 Transcribe detects the language itself. Its only Arabic language
  code is Egyptian, which would be the wrong hint.

A model spec with a revision, such as a fine-tuned checkpoint, is loaded at
exactly that Hugging Face commit. The revision is always a full commit ID,
which the Hub can never point at other weights.

Heavy libraries are imported inside the classes, so tests and dry runs work
without torch, transformers or the API clients installed.
"""

from __future__ import annotations

import base64
import os
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import numpy as np

from rawi_bakeoff.audio import TARGET_RATE, encode_wav
from rawi_bakeoff.config import ARABIC, ModelSpec
from rawi_bakeoff.data import sample_fake_outputs


class MissingSecretError(RuntimeError):
    """The model needs a key that is not set."""


@dataclass(frozen=True)
class Output:
    """The transcript of one clip, or the error that stopped it."""

    text: str = ""
    error: str | None = None


def _describe(error: BaseException) -> str:
    return f"{type(error).__name__}: {error}"[:500]


class Transcriber:
    """Base class. Subclasses implement `_transcribe_batch`."""

    def __init__(self, spec: ModelSpec) -> None:
        self.spec = spec
        self.batch_size = spec.batch_size

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        raise NotImplementedError

    def transcribe(self, audio: Sequence[np.ndarray]) -> list[Output]:
        """Transcribe a batch. A clip that fails gets an error, not an exception."""
        try:
            return [Output(text=text.strip()) for text in self._transcribe_batch(audio)]
        except Exception as error:
            if len(audio) == 1:
                return [Output(error=_describe(error))]
        # The batch failed as a whole, for example by running out of memory.
        # Try the clips one at a time so one bad clip does not sink the rest.
        outputs: list[Output] = []
        for samples in audio:
            outputs.extend(self.transcribe([samples]))
        return outputs

    def close(self) -> None:
        """Free the model, so the next candidate has the GPU to itself."""


def _torch_device() -> tuple[str, object]:
    import torch

    if torch.cuda.is_available():
        return "cuda", torch.float16
    return "cpu", torch.float32


def _free_gpu() -> None:
    import gc

    import torch

    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def _hf_token() -> str | None:
    return os.environ.get("HF_TOKEN") or None


def _revision(spec: ModelSpec) -> dict[str, str]:
    """The revision argument for a Hugging Face load, when the spec pins one.

    The bake-off baselines pin none and are loaded exactly as they were for
    the published results.
    """
    return {"revision": spec.revision} if spec.revision else {}


class WhisperTranscriber(Transcriber):
    def __init__(self, spec: ModelSpec) -> None:
        super().__init__(spec)
        from transformers import pipeline

        device, dtype = _torch_device()
        self._pipeline = pipeline(
            "automatic-speech-recognition",
            model=spec.model_id,
            dtype=dtype,
            device=device,
            token=_hf_token(),
            **_revision(spec),
        )

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        results = self._pipeline(
            [{"raw": samples, "sampling_rate": TARGET_RATE} for samples in audio],
            batch_size=len(audio),
            # Clips longer than Whisper's 30 second window are split and rejoined.
            chunk_length_s=30,
            generate_kwargs={"language": ARABIC, "task": "transcribe"},
        )
        return [result["text"] for result in results]

    def close(self) -> None:
        self._pipeline = None
        _free_gpu()


class _CohereBase(Transcriber):
    def __init__(self, spec: ModelSpec) -> None:
        super().__init__(spec)
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        device, dtype = _torch_device()
        token = _hf_token()
        self._processor = AutoProcessor.from_pretrained(
            spec.model_id, token=token, **_revision(spec)
        )
        self._model = AutoModelForSpeechSeq2Seq.from_pretrained(
            spec.model_id, dtype=dtype, token=token, **_revision(spec)
        ).to(device)
        self._model.eval()

    def close(self) -> None:
        self._model = None
        self._processor = None
        _free_gpu()


class CohereAsrTranscriber(_CohereBase):
    """Cohere Transcribe Arabic 07-2026, following its model card."""

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        import torch

        texts: list[str] = []
        for samples in audio:
            inputs = self._processor(
                audio=samples,
                sampling_rate=TARGET_RATE,
                return_tensors="pt",
                language=ARABIC,
            )
            # Long clips are split into chunks. The index says how to rejoin them.
            chunk_index = inputs.get("audio_chunk_index")
            inputs = inputs.to(self._model.device, dtype=self._model.dtype)
            with torch.inference_mode():
                tokens = self._model.generate(**inputs, max_new_tokens=256)
            decoded = self._processor.decode(
                tokens,
                skip_special_tokens=True,
                audio_chunk_index=chunk_index,
                language=ARABIC,
            )
            texts.append(decoded if isinstance(decoded, str) else decoded[0])
        return texts


class CohereAsrV2Transcriber(_CohereBase):
    """Cohere Transcribe 2.0 and 2.0 Nano, following their model card."""

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        import torch

        inputs = self._processor.apply_transcription_request(
            list(audio), language=ARABIC
        )
        chunk_index = inputs["audio_chunk_index"]
        inputs = inputs.to(self._model.device, dtype=self._model.dtype)
        with torch.inference_mode():
            tokens = self._model.generate(**inputs)
        decoded = self._processor.decode(
            tokens, skip_special_tokens=True, audio_chunk_index=chunk_index
        )
        return list(decoded)


# HTTP statuses that mean the request itself is wrong: a bad request, a bad
# or missing key, no permission, or no such model. Trying again cannot help.
NO_RETRY_STATUSES = frozenset({400, 401, 403, 404})


def _http_status(error: BaseException) -> int | None:
    """The HTTP status an API client error carries, if it carries one.

    The OpenAI client names it `status_code` and the Gemini client `code`.
    """
    for name in ("status_code", "code"):
        value = getattr(error, name, None)
        if isinstance(value, int):
            return value
    return None


class ApiTranscriber(Transcriber):
    """Base for the hosted baselines: retries, and a few requests at a time."""

    attempts = 5
    workers = 4

    def __init__(
        self, spec: ModelSpec, *, sleep: Callable[[float], None] = time.sleep
    ) -> None:
        super().__init__(spec)
        self._sleep = sleep

    def _transcribe_one(self, wav: bytes) -> str:
        raise NotImplementedError

    def _with_retries(self, samples: np.ndarray) -> Output:
        wav = encode_wav(samples)
        error: BaseException | None = None
        for attempt in range(self.attempts):
            if attempt:
                # Waits 2, 4, 8 and 16 seconds, which rides out rate limits.
                self._sleep(2.0**attempt)
            try:
                return Output(text=(self._transcribe_one(wav) or "").strip())
            except Exception as caught:
                error = caught
                if _http_status(caught) in NO_RETRY_STATUSES:
                    break
        return Output(error=_describe(error) if error else "unknown error")

    def transcribe(self, audio: Sequence[np.ndarray]) -> list[Output]:
        with ThreadPoolExecutor(max_workers=self.workers) as pool:
            return list(pool.map(self._with_retries, audio))


def _require_secret(spec: ModelSpec) -> str:
    value = os.environ.get(spec.secret or "")
    if not value:
        raise MissingSecretError(f"{spec.secret} is not set")
    return value


class OpenAITranscriber(ApiTranscriber):
    def __init__(
        self, spec: ModelSpec, *, client: object | None = None, **kwargs
    ) -> None:
        super().__init__(spec, **kwargs)
        if client is None:
            from openai import OpenAI

            client = OpenAI(api_key=_require_secret(spec))
        self._client = client

    def _transcribe_one(self, wav: bytes) -> str:
        response = self._client.audio.transcriptions.create(
            model=self.spec.model_id,
            file=("clip.wav", wav, "audio/wav"),
            # gpt-transcribe takes `languages` in place of the older `language`.
            extra_body={"languages": [ARABIC, "en"]},
        )
        return response.text


class GeminiTranscriber(ApiTranscriber):
    def __init__(
        self, spec: ModelSpec, *, client: object | None = None, **kwargs
    ) -> None:
        super().__init__(spec, **kwargs)
        if client is None:
            from google import genai

            client = genai.Client(
                api_key=_require_secret(spec),
                http_options={"api_version": "v1beta"},
            )
        self._client = client

    def _transcribe_one(self, wav: bytes) -> str:
        response = self._client.interactions.create(
            model=self.spec.model_id,
            input=[
                {
                    "type": "audio",
                    "data": base64.b64encode(wav).decode("ascii"),
                    "mime_type": "audio/wav",
                }
            ],
        )
        return response.output_text


class FakeTranscriber(Transcriber):
    """Stands in for a model in dry runs. It only knows the built-in sample."""

    def __init__(self, spec: ModelSpec) -> None:
        super().__init__(spec)
        self._outputs = sample_fake_outputs()

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        # A clip that is not one of the sample clips, such as a heritage clip
        # voiced by the fake voice, gets an empty transcript.
        return [self._outputs.get(len(samples), "") for samples in audio]


_KINDS: dict[str, type[Transcriber]] = {
    "whisper": WhisperTranscriber,
    "cohere_asr": CohereAsrTranscriber,
    "cohere_asr_v2": CohereAsrV2Transcriber,
    "openai": OpenAITranscriber,
    "gemini": GeminiTranscriber,
    "fake": FakeTranscriber,
}


def build_transcriber(spec: ModelSpec) -> Transcriber:
    """Load the model for a candidate. Raises MissingSecretError without its key."""
    if spec.secret_required and not os.environ.get(spec.secret or ""):
        raise MissingSecretError(f"{spec.secret} is not set")
    return _KINDS[spec.kind](spec)
