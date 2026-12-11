"""Dev set scoring during training. Dev slices only, never a test split."""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path

from rawi_eval import cer, wer
from rawi_train.adapters import Adapter
from rawi_train.data import Clip

# Room for the longest transcript a 30 second clip can have, and inside
# Whisper's limit of 448 tokens with its four prompt tokens.
MAX_NEW_TOKENS = 440


def transcribe_clips(
    adapter: Adapter,
    clips: Sequence[Clip],
    batch_size: int,
    max_new_tokens: int = MAX_NEW_TOKENS,
) -> list[str]:
    """Transcribe clips in batches of similar length, in the given order."""
    order = sorted(range(len(clips)), key=lambda index: len(clips[index].audio))
    outputs = [""] * len(clips)
    for start in range(0, len(order), batch_size):
        positions = order[start : start + batch_size]
        texts = adapter.transcribe(
            [clips[position].audio for position in positions],
            max_new_tokens=max_new_tokens,
        )
        for position, text in zip(positions, texts, strict=True):
            outputs[position] = text
    return outputs


def evaluate_dev(
    adapter: Adapter,
    dev: Mapping[str, Sequence[Clip]],
    batch_size: int,
    outputs_dir: Path | None = None,
    max_new_tokens: int = MAX_NEW_TOKENS,
) -> dict[str, dict[str, float]]:
    """WER and CER (in percent) of the model on each dev slice."""
    was_training = adapter.model.training
    adapter.model.eval()
    scores: dict[str, dict[str, float]] = {}
    for name, clips in dev.items():
        clips = list(clips)
        references = [clip.text for clip in clips]
        outputs = transcribe_clips(adapter, clips, batch_size, max_new_tokens)
        words, characters = wer(references, outputs), cer(references, outputs)
        scores[name] = {
            "wer": round(100 * (words.rate or 0.0), 2),
            "cer": round(100 * (characters.rate or 0.0), 2),
            "clips": len(clips),
            "insertions": words.insertions,
            "deletions": words.deletions,
            "substitutions": words.substitutions,
        }
        if outputs_dir is not None:
            outputs_dir.mkdir(parents=True, exist_ok=True)
            lines = [
                json.dumps(
                    {"id": clip.id, "reference": clip.text, "output": output},
                    ensure_ascii=False,
                )
                for clip, output in zip(clips, outputs, strict=True)
            ]
            (outputs_dir / f"{name}.jsonl").write_text(
                "\n".join(lines) + "\n", encoding="utf-8"
            )
    adapter.model.train(was_training)
    return scores
