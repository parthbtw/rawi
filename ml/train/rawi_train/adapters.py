"""One adapter per model family, so the training loop is the same for both.

An adapter knows how to turn clips into a training batch, how to get the loss
and how to transcribe audio with its model. The master weights are kept in 32
bit. On a GPU the maths runs in bf16 through autocast (mixed precision), which
is how "bf16 training" keeps small weight updates from being rounded away.
"""

from __future__ import annotations

import contextlib
from collections.abc import Callable, Sequence
from pathlib import Path

import numpy as np
import torch

from rawi_train.config import LANGUAGE, SAMPLE_RATE
from rawi_train.data import Clip

Batch = dict[str, torch.Tensor]


def autocast(device: torch.device) -> contextlib.AbstractContextManager:
    """bf16 maths on a GPU, plain 32 bit on a CPU."""
    if device.type == "cuda":
        return torch.autocast(device_type="cuda", dtype=torch.bfloat16)
    return contextlib.nullcontext()


class Adapter:
    """Shared loading, saving and loss. Subclasses add the model specifics."""

    kind = ""

    def __init__(self, model: torch.nn.Module, processor: object) -> None:
        self.model = model
        self.processor = processor
        self.collator: Callable[[Sequence[Clip]], Batch]

    @classmethod
    def load(
        cls,
        model_ref: str | Path,
        revision: str | None = None,
        token: str | None = None,
    ) -> Adapter:
        """Load a model and its processor from the Hub or from a folder."""
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        local = Path(model_ref).is_dir()
        extra = {} if local else {"revision": revision, "token": token}
        model = AutoModelForSpeechSeq2Seq.from_pretrained(
            str(model_ref), dtype=torch.float32, **extra
        )
        processor = AutoProcessor.from_pretrained(str(model_ref), **extra)
        adapter = cls(model, processor)
        adapter.configure()
        return adapter

    def configure(self) -> None:
        """Set model options and build the collator of this family."""
        raise NotImplementedError

    @property
    def device(self) -> torch.device:
        return next(self.model.parameters()).device

    def to(self, device: torch.device | str) -> Adapter:
        self.model.to(device)
        return self

    def parameter_count(self) -> int:
        return sum(parameter.numel() for parameter in self.model.parameters())

    def train_batch(self, clips: Sequence[Clip]) -> Batch:
        """Turn clips into the tensors one weight update needs."""
        return self.collator(clips)

    def too_long(self, texts: Sequence[str]) -> list[int]:
        """Positions of transcripts that are longer than the model accepts."""
        return []

    def loss(self, batch: Batch) -> torch.Tensor:
        """The training loss of one batch, with bf16 maths on a GPU."""
        device = self.device
        moved = {name: tensor.to(device) for name, tensor in batch.items()}
        with autocast(device):
            return self.model(**moved).loss

    def transcribe(
        self, audio: Sequence[np.ndarray], max_new_tokens: int = 256
    ) -> list[str]:
        raise NotImplementedError

    def save(self, folder: Path) -> None:
        """Save model and processor so `from_pretrained(folder)` loads them."""
        folder.mkdir(parents=True, exist_ok=True)
        self.model.save_pretrained(folder)
        self.processor.save_pretrained(folder)


class CohereCollator:
    """Turns clips into a Cohere training batch. Holds no model."""

    def __init__(self, processor: object) -> None:
        self.processor = processor

    def __call__(self, clips: Sequence[Clip]) -> Batch:
        prompt = {"type": "text", "language": LANGUAGE, "transcript_mode": "verbatim"}
        conversations = [
            [
                {
                    "role": "user",
                    "content": [{"type": "audio", "audio": clip.audio}, prompt],
                },
                {"role": "assistant", "content": clip.text},
            ]
            for clip in clips
        ]
        # The processor builds the decoder prompt and the labels. Labels cover
        # the transcript and its end token only, as the model docs describe.
        inputs = self.processor.apply_chat_template(
            conversations,
            tokenize=True,
            return_dict=True,
            processor_kwargs={"output_labels": True},
        )
        self._end_at_once(inputs, [not clip.text.strip() for clip in clips])
        names = ("input_features", "attention_mask", "decoder_input_ids", "labels")
        return {name: inputs[name] for name in names}

    def _end_at_once(self, inputs: Batch, empty: Sequence[bool]) -> None:
        """Make the label of a clip with no speech the end token alone.

        The chat template writes an empty transcript as "[]", which would
        teach the model to write brackets for silence. For such a clip the
        only label is the end token, right after the prompt.
        """
        tokenizer = self.processor.tokenizer
        labels, decoder = inputs["labels"], inputs["decoder_input_ids"]
        for row, no_text in enumerate(empty):
            if not no_text:
                continue
            first = int((labels[row] != -100).nonzero()[0])
            labels[row] = -100
            labels[row, first] = tokenizer.eos_token_id
            decoder[row, first + 1 :] = tokenizer.pad_token_id


class CohereAdapter(Adapter):
    """Cohere Transcribe 2.0 (`cohere_asr_v2` in transformers)."""

    kind = "cohere_asr_v2"

    def configure(self) -> None:
        self.collator = CohereCollator(self.processor)

    @torch.inference_mode()
    def transcribe(
        self, audio: Sequence[np.ndarray], max_new_tokens: int = 256
    ) -> list[str]:
        inputs = self.processor.apply_transcription_request(
            [np.asarray(clip, dtype=np.float32) for clip in audio], language=LANGUAGE
        )
        chunks = inputs["audio_chunk_index"]
        device = self.device
        tensors = {
            name: value.to(device)
            for name, value in inputs.items()
            if isinstance(value, torch.Tensor)
        }
        with autocast(device):
            output = self.model.generate(**tensors, max_new_tokens=max_new_tokens)
        return self.processor.decode(
            output, skip_special_tokens=True, audio_chunk_index=chunks
        )


def _whisper_features(processor: object, audio: Sequence[np.ndarray]) -> torch.Tensor:
    # Whisper pads or cuts every clip to 30 seconds.
    extracted = processor.feature_extractor(
        [np.asarray(clip, dtype=np.float32) for clip in audio],
        sampling_rate=SAMPLE_RATE,
        return_tensors="pt",
    )
    return extracted.input_features


class WhisperCollator:
    """Turns clips into a Whisper training batch. Holds no model."""

    def __init__(self, processor: object, start_token: int, max_tokens: int) -> None:
        self.processor = processor
        self.start_token = start_token
        self.max_tokens = max_tokens

    def __call__(self, clips: Sequence[Clip]) -> Batch:
        tokens = self.processor.tokenizer(
            [clip.text for clip in clips], padding=True, return_tensors="pt"
        )
        labels = tokens.input_ids.masked_fill(tokens.attention_mask == 0, -100)
        # The model adds the start token itself when it shifts the labels.
        if (labels[:, 0] == self.start_token).all():
            labels = labels[:, 1:]
        if labels.shape[1] > self.max_tokens:
            longest = max(clips, key=lambda clip: len(clip.text))
            raise ValueError(
                f"The transcript of {longest.id} is longer than Whisper's "
                f"{self.max_tokens} token limit."
            )
        features = _whisper_features(self.processor, [clip.audio for clip in clips])
        return {"input_features": features, "labels": labels}


class WhisperAdapter(Adapter):
    """Whisper large-v3."""

    kind = "whisper"

    def configure(self) -> None:
        self.processor.tokenizer.set_prefix_tokens(language=LANGUAGE, task="transcribe")
        # The saved checkpoint transcribes Arabic unless told otherwise.
        self.model.generation_config.language = LANGUAGE
        self.model.generation_config.task = "transcribe"
        self.model.generation_config.forced_decoder_ids = None
        self.collator = WhisperCollator(
            self.processor,
            start_token=int(self.model.config.decoder_start_token_id),
            max_tokens=int(self.model.config.max_target_positions),
        )

    def too_long(self, texts: Sequence[str]) -> list[int]:
        # The start token is not part of the labels, so it does not count.
        limit = int(self.model.config.max_target_positions) + 1
        tokenizer = self.processor.tokenizer
        return [
            position
            for position, text in enumerate(texts)
            if len(tokenizer(text).input_ids) > limit
        ]

    @torch.inference_mode()
    def transcribe(
        self, audio: Sequence[np.ndarray], max_new_tokens: int = 256
    ) -> list[str]:
        device = self.device
        features = _whisper_features(self.processor, audio).to(device)
        with autocast(device):
            output = self.model.generate(
                input_features=features,
                language=LANGUAGE,
                task="transcribe",
                max_new_tokens=max_new_tokens,
            )
        texts = self.processor.tokenizer.batch_decode(output, skip_special_tokens=True)
        return [text.strip() for text in texts]


ADAPTERS: dict[str, type[Adapter]] = {
    adapter.kind: adapter for adapter in (CohereAdapter, WhisperAdapter)
}


def load_adapter(
    kind: str,
    model_ref: str | Path,
    revision: str | None = None,
    token: str | None = None,
) -> Adapter:
    """Load the adapter for a model family."""
    return ADAPTERS[kind].load(model_ref, revision=revision, token=token)
