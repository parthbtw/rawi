"""The real engine: a Hugging Face speech model at one pinned revision.

Two model families are supported, told apart by `model_type` in the repo's
config.json: `cohere_asr_v2` (Cohere Transcribe 2.0) and `whisper`. A model
fine-tuned from either keeps its family, so it loads the same way.

The model and its processor are both read from one snapshot folder of the
Hugging Face cache, the one for the commit named by RAWI_MODEL_REVISION, so
they cannot come from different revisions. The revision reported in
GET /health is the commit that folder belongs to.

torch, transformers and huggingface_hub are imported only inside the
functions that need them. They are in the `model` dependency group, which
the tests and the stub do not install.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Protocol

import numpy as np

from rawi_asr.audio import DecodedAudio
from rawi_asr.config import (
    ENGINE_SAMPLE_RATE,
    LINE_TIMING_VAD,
    LINE_TIMING_WORDS,
    LINE_TIMINGS,
    MODEL_FOLDER_ENV,
    MODEL_REVISION_ENV,
    Settings,
)
from rawi_asr.errors import ErrorCode, ServiceError
from rawi_asr.lines import MAX_LINE_SECONDS, Line, Word, fit_lines, words_to_lines
from rawi_asr.quiet import cut_quiet
from rawi_asr.stub import StubStream
from rawi_asr.vad import (
    Region,
    quiet_stretches,
    share_inside,
    speech_regions,
    split_long_regions,
    steady_until,
)

logger = logging.getLogger(__name__)

LANGUAGE = "ar"
# A full commit id, so the model cannot change under a moving name such as
# `main` or a tag.
_FULL_COMMIT = re.compile(r"[0-9a-f]{40}")
# A folder inside a model repo: names joined by single slashes. A name
# starts with a letter or digit, so `..` and an absolute path do not match.
_NAME = r"[A-Za-z0-9][A-Za-z0-9._-]*"
_REPO_FOLDER = re.compile(rf"{_NAME}(/{_NAME})*")
# Pieces of audio sent through the model together.
BATCH_SIZE = 8
# In `vad` timing, a pause this long ends a line.
VAD_LINE_PAUSE_SECONDS = 0.45
# In `words` timing, fewer words than this share inside the loud parts of
# the clip is logged as a warning. It is the sign of drifting timestamps.
LOW_TIMING_AGREEMENT = 0.8
# A word the model times more than this long before the first speech in the
# clip is moved to where the speech starts. Cohere Transcribe 2.0 sometimes
# puts the first words of a clip inside a long quiet lead.
EARLY_WORD_MARGIN_SECONDS = 1.0
# The least time each moved word should get.
HELD_WORD_SECONDS = 0.2
# Words that follow each other at least this fast, in words per second, are
# real speech, however faint. The words the model misplaces in a lead are
# a few words scattered over many seconds.
SPOKEN_WORDS_PER_SECOND = 1.0


class TimestampsUnavailable(Exception):
    """The model gave text but no usable word timestamps for it."""


class Backend(Protocol):
    """One model family."""

    def words(self, samples: np.ndarray) -> list[Word]:
        """Transcribe one clip and time every word."""
        ...

    def texts(self, pieces: Sequence[np.ndarray]) -> list[str]:
        """Transcribe each piece of audio on its own."""
        ...


class HfEngine:
    """Transcribes clips with one loaded model."""

    streaming = False

    def __init__(
        self,
        model_id: str,
        model_revision: str,
        backend: Backend,
        line_timing: str = LINE_TIMING_WORDS,
    ) -> None:
        self.model_id = model_id
        self.model_revision = model_revision
        self.line_timing = line_timing
        self._backend = backend
        # One clip at a time. The GPU is not shared between requests.
        self._lock = threading.Lock()

    def transcribe(self, audio: DecodedAudio) -> list[Line]:
        regions = speech_regions(audio.samples)
        if not regions:
            # Nothing in the clip is loud enough to be speech. The model is
            # not asked, because some models invent words for silence.
            logger.info(
                "No speech found in %.1f s of audio. The model was not asked.",
                audio.duration,
            )
            return []
        started = time.monotonic()
        with self._lock:
            lines, timing, agreement = self._lines(audio, regions)
        logger.info(
            "Transcribed %.1f s of audio in %.1f s: %d lines, timing from %s, "
            "share of words inside speech regions %s",
            audio.duration,
            time.monotonic() - started,
            len(lines),
            timing,
            "n/a" if agreement is None else f"{agreement:.2f}",
        )
        return lines

    def open_stream(self) -> StubStream:
        raise ServiceError(
            ErrorCode.STREAMING_UNAVAILABLE,
            "Live captions are not available with this model.",
        )

    def _lines(
        self, audio: DecodedAudio, regions: list[Region]
    ) -> tuple[list[Line], str, float | None]:
        if self.line_timing == LINE_TIMING_WORDS:
            # The model does not hear the long stretches without speech.
            short = cut_quiet(audio.samples, quiet_stretches(audio.samples, regions))
            try:
                if short is None:
                    words = self._backend.words(audio.samples)
                else:
                    logger.info(
                        "Cut %.1f s without speech out of %.1f s of audio "
                        "before asking the model.",
                        short.removed_seconds,
                        audio.duration,
                    )
                    words = [
                        short.in_clip(word)
                        for word in self._backend.words(short.samples)
                    ]
            except TimestampsUnavailable as problem:
                logger.warning(
                    "No word timestamps for this clip (%s). "
                    "Timing its lines from the audio instead.",
                    problem,
                )
            else:
                agreement = share_inside([(w.start, w.end) for w in words], regions)
                if agreement < LOW_TIMING_AGREEMENT:
                    logger.warning(
                        "Only %.0f%% of the words sit where the clip has speech. "
                        "The word timestamps of this model may be drifting.",
                        agreement * 100,
                    )
                moved = 0
                speech_start = regions[0][0]
                # Only a lead that holds nothing but steady background is
                # proof that no word was spoken there. Faint speech the
                # loudness check missed keeps the times the model gave it.
                if steady_until(
                    audio.samples, speech_start - EARLY_WORD_MARGIN_SECONDS
                ):
                    words, moved = hold_words_to_the_speech(words, speech_start)
                if moved:
                    logger.info(
                        "Moved %d words that the model timed before the speech "
                        "starts at %.1f s.",
                        moved,
                        speech_start,
                    )
                return (
                    words_to_lines(words, audio.duration),
                    LINE_TIMING_WORDS,
                    agreement,
                )
        return self._lines_from_regions(audio), LINE_TIMING_VAD, None

    def _lines_from_regions(self, audio: DecodedAudio) -> list[Line]:
        """Time lines by the pauses in the audio, one model call per line."""
        spans = split_long_regions(
            speech_regions(audio.samples, min_silence=VAD_LINE_PAUSE_SECONDS),
            audio.samples,
            MAX_LINE_SECONDS,
        )
        lines: list[Line] = []
        for first in range(0, len(spans), BATCH_SIZE):
            batch = spans[first : first + BATCH_SIZE]
            pieces = [
                audio.samples[
                    int(begin * ENGINE_SAMPLE_RATE) : int(end * ENGINE_SAMPLE_RATE)
                ]
                for begin, end in batch
            ]
            texts = self._backend.texts(pieces)
            lines.extend(
                Line(begin, end, text)
                for (begin, end), text in zip(batch, texts, strict=True)
            )
        return fit_lines(lines, audio.duration)


def hold_words_to_the_speech(
    words: Sequence[Word], speech_start: float
) -> tuple[list[Word], int]:
    """Move words timed in the quiet lead of a clip to where its speech starts.

    Returns the words, in their order, and how many were moved. The words
    up to the last one that starts in the lead were spoken between the
    start of the speech and the first word after them, so they are spread
    evenly over that stretch.

    Words in the lead that follow each other at the pace of speech are left
    alone: they are faint speech that the loudness check did not hear, and
    the model timed them right.

    Only the lead is looked at. Between two stretches of speech the
    loudness check can miss quiet words, so a word there is left where the
    model put it.
    """
    earliest = speech_start - EARLY_WORD_MARGIN_SECONDS
    in_lead = [index for index, word in enumerate(words) if word.start < earliest]
    if not in_lead:
        return list(words), 0
    count = in_lead[-1] + 1
    span = max(word.end for word in words[:count]) - words[0].start
    if count >= span * SPOKEN_WORDS_PER_SECOND:
        return list(words), 0
    if count < len(words):
        finish = words[count].start
    else:
        finish = max(
            speech_start + count * HELD_WORD_SECONDS,
            max(word.end for word in words[:count]),
        )
    begin = speech_start
    if finish - begin < count * HELD_WORD_SECONDS:
        # Too little room after the speech starts. Use the margin before it.
        begin = max(earliest, finish - count * HELD_WORD_SECONDS)
    step = (finish - begin) / count
    held = [
        Word(begin + index * step, begin + (index + 1) * step, word.text)
        for index, word in enumerate(words[:count])
    ]
    return [*held, *words[count:]], count


def load_hf_engine(
    settings: Settings,
    *,
    snapshot_download: Callable[..., str] | None = None,
    backends: dict[str, Callable[[Path], Backend]] | None = None,
    gpu_available: Callable[[], bool] | None = None,
) -> HfEngine:
    """Fetch the pinned snapshot of the model repo and load it.

    `snapshot_download`, `backends` and `gpu_available` are replaced in
    tests, which have no model packages, no GPU and no network.
    """
    revision = settings.model_revision
    if revision is None or not _FULL_COMMIT.fullmatch(revision):
        raise _unavailable(
            f"The model '{settings.model_id}' needs {MODEL_REVISION_ENV} set to "
            "the full 40 character commit id of the revision to load."
        )
    if settings.line_timing not in LINE_TIMINGS:
        raise _unavailable(
            f"RAWI_LINE_TIMING is '{settings.line_timing}'. "
            f"It must be one of: {', '.join(LINE_TIMINGS)}."
        )
    model_folder = settings.model_folder
    if model_folder is not None and not _REPO_FOLDER.fullmatch(model_folder):
        raise _unavailable(
            f"{MODEL_FOLDER_ENV} is '{model_folder}'. It must be a folder "
            "inside the model repo, written like runs/my-run."
        )
    backends = BACKENDS if backends is None else backends
    try:
        if snapshot_download is None:
            from huggingface_hub import snapshot_download
        snapshot = Path(
            snapshot_download(
                settings.model_id, revision=revision, **folder_filter(model_folder)
            )
        )
        loaded_revision = snapshot.name
        if loaded_revision != revision:
            raise _unavailable(
                f"Asked for revision {revision} of '{settings.model_id}' "
                f"but found {loaded_revision}."
            )
        folder = snapshot / model_folder if model_folder else snapshot
        model_type = json.loads((folder / "config.json").read_text("utf-8")).get(
            "model_type"
        )
        if model_type not in backends:
            raise _unavailable(
                f"The model '{settings.model_id}' is of type '{model_type}'. "
                f"Supported types: {', '.join(sorted(backends))}."
            )
        on_gpu = (_gpu_available if gpu_available is None else gpu_available)()
        if settings.require_gpu and not on_gpu:
            # A model on the CPU would still answer, many times slower,
            # and nothing in the answers would show it.
            raise _unavailable(
                f"The model '{settings.model_id}' was deployed with a GPU but "
                "no GPU can be used in this container."
            )
        backend = backends[model_type](folder)
    except ServiceError:
        raise
    except Exception as error:
        logger.exception("Could not load the model '%s'", settings.model_id)
        raise _unavailable(
            f"The model '{settings.model_id}' at revision {revision} "
            f"could not be loaded: {type(error).__name__}."
        ) from error
    logger.info(
        "Loaded %s%s (%s) at revision %s on %s",
        settings.model_id,
        f", folder {model_folder}" if model_folder else "",
        model_type,
        loaded_revision,
        "the GPU" if on_gpu else "the CPU",
    )
    return HfEngine(settings.model_id, loaded_revision, backend, settings.line_timing)


def folder_filter(model_folder: str | None) -> dict[str, list[str]]:
    """Extra arguments that make `snapshot_download` fetch one folder only.

    Empty for a model at the top level of its repo, so that call stays
    exactly as it was. The image build uses the same filter, so the running
    service asks for the files that were put into the image and no others.
    """
    if not model_folder:
        return {}
    return {"allow_patterns": [f"{model_folder}/*"]}


def _unavailable(message: str) -> ServiceError:
    return ServiceError(ErrorCode.MODEL_UNAVAILABLE, message)


def _gpu_available() -> bool:
    import torch

    return bool(torch.cuda.is_available())


def _device() -> str:
    return "cuda" if _gpu_available() else "cpu"


class CohereAsrV2Backend:
    """Cohere Transcribe 2.0 and models fine-tuned from it.

    The processor cuts audio longer than about 35 seconds at quiet points
    and `audio_chunk_index` puts the pieces back in order.
    """

    def __init__(self, folder: Path) -> None:
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        self._processor = AutoProcessor.from_pretrained(folder)
        self._model = AutoModelForSpeechSeq2Seq.from_pretrained(folder)
        self._model.to(_device()).eval()

    def words(self, samples: np.ndarray) -> list[Word]:
        import torch

        inputs = self._processor.apply_transcription_request(samples, language=LANGUAGE)
        chunk_index = inputs["audio_chunk_index"]
        inputs = inputs.to(self._model.device, dtype=self._model.dtype)
        with torch.inference_mode():
            output = self._model.generate(**inputs, return_alignment_logits=True)
        texts = self._processor.decode(output.sequences, skip_special_tokens=True)
        if not any(text.strip() for text in texts):
            return []
        try:
            aligned = self._processor.align_word_timestamps(
                texts,
                output.alignment_logits,
                inputs["attention_mask"],
                language=LANGUAGE,
                audio_chunk_index=chunk_index,
            )[0]
        except Exception as error:
            raise TimestampsUnavailable(type(error).__name__) from error
        if aligned.get("alignment_error") or aligned.get("unaligned_words"):
            raise TimestampsUnavailable(
                str(aligned.get("alignment_error") or "some words were not aligned")
            )
        return _words_from_chunks(aligned.get("chunks") or [])

    def texts(self, pieces: Sequence[np.ndarray]) -> list[str]:
        import torch

        inputs = self._processor.apply_transcription_request(
            list(pieces), language=LANGUAGE
        )
        chunk_index = inputs["audio_chunk_index"]
        inputs = inputs.to(self._model.device, dtype=self._model.dtype)
        with torch.inference_mode():
            tokens = self._model.generate(**inputs)
        return list(
            self._processor.decode(
                tokens, skip_special_tokens=True, audio_chunk_index=chunk_index
            )
        )


class WhisperBackend:
    """Whisper and models fine-tuned from it.

    Whisper invents text for silence and steady noise. The engine never
    sends it a clip with no speech regions, but noise between utterances
    can still produce stray words.
    """

    def __init__(self, folder: Path) -> None:
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline

        device = _device()
        processor = AutoProcessor.from_pretrained(folder)
        model = AutoModelForSpeechSeq2Seq.from_pretrained(
            folder, dtype=torch.float16 if device == "cuda" else torch.float32
        )
        model.to(device).eval()
        self._pipeline = pipeline(
            "automatic-speech-recognition",
            model=model,
            tokenizer=processor.tokenizer,
            feature_extractor=processor.feature_extractor,
        )

    def _run(self, audio: object, timestamps: bool) -> object:
        return self._pipeline(
            audio,
            chunk_length_s=30,
            batch_size=BATCH_SIZE,
            return_timestamps="word" if timestamps else False,
            generate_kwargs={"language": "arabic", "task": "transcribe"},
            ignore_warning=True,
        )

    def words(self, samples: np.ndarray) -> list[Word]:
        try:
            result = self._run(_pipeline_audio(samples), timestamps=True)
        except (ValueError, KeyError, AttributeError) as error:
            # A model saved without alignment heads cannot time its words.
            raise TimestampsUnavailable(type(error).__name__) from error
        return _words_from_chunks(result.get("chunks") or [])

    def texts(self, pieces: Sequence[np.ndarray]) -> list[str]:
        results = self._run([_pipeline_audio(piece) for piece in pieces], False)
        return [result["text"].strip() for result in results]


def _pipeline_audio(samples: np.ndarray) -> dict:
    return {"raw": samples, "sampling_rate": ENGINE_SAMPLE_RATE}


def _words_from_chunks(chunks: Sequence[dict]) -> list[Word]:
    """Read the `{"text", "timestamp": (start, end)}` items both families give."""
    words: list[Word] = []
    for chunk in chunks:
        start, end = chunk["timestamp"]
        if start is None:
            start = words[-1].end if words else 0.0
        if end is None:
            # Whisper leaves the last word open when the audio is cut off.
            end = start
        words.append(Word(float(start), float(end), str(chunk["text"]).strip()))
    return words


BACKENDS: dict[str, Callable[[Path], Backend]] = {
    "cohere_asr_v2": CohereAsrV2Backend,
    "whisper": WhisperBackend,
}
