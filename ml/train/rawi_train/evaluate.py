"""Dev set scoring during training. Dev slices only, never a test split."""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path

from rawi_eval import cer, wer
from rawi_train import selection
from rawi_train.adapters import Adapter
from rawi_train.data import Clip
from rawi_train.selection import JOINED_CER, JOINED_WER, METRIC_VERSION

DEV_OUTPUTS = "dev_outputs"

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


def _percent(rate: float | None) -> float:
    return round(100 * (rate or 0.0), 2)


def joined_scores(
    references: Sequence[str], outputs: Sequence[str]
) -> dict[str, float]:
    """The joined WER and CER (in percent) the selection rule reads."""
    version = METRIC_VERSION
    return {
        JOINED_WER: _percent(wer(references, outputs, metric_version=version).rate),
        JOINED_CER: _percent(cer(references, outputs, metric_version=version).rate),
    }


def output_path(outputs_dir: Path, name: str) -> Path:
    """Where the dev transcripts of one slice at one step are kept."""
    return outputs_dir / f"{name}.jsonl"


def with_joined(
    dev_scores: Mapping[str, Mapping[str, float]], outputs_dir: Path
) -> dict[str, dict[str, float]]:
    """Dev scores with the joined WER and CER, added where they are missing.

    Scores written before 12 December 2026 hold the plain WER only. Every
    dev pass saved its transcripts, so the joined numbers are worked out from
    those files. Nothing is transcribed again.
    """
    filled: dict[str, dict[str, float]] = {}
    for name, scores in dev_scores.items():
        filled[name] = dict(scores)
        if JOINED_WER in scores and JOINED_CER in scores:
            continue
        path = output_path(outputs_dir, name)
        if not path.is_file():
            raise FileNotFoundError(
                f"{path} is missing, so the dev scores of {name} cannot be "
                "worked out again under the joined WER."
            )
        rows = [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        filled[name].update(
            joined_scores(
                [row["reference"] for row in rows], [row["output"] for row in rows]
            )
        )
    return filled


def step_outputs(run_dir: Path, step: int) -> Path:
    """The folder with the dev transcripts a run wrote at one step."""
    return run_dir / DEV_OUTPUTS / f"step-{step:07d}"


def by_the_rule(record: Mapping[str, object], run_dir: Path) -> dict[str, object]:
    """A saved dev record with the numbers the rule reads today.

    A record of a run made after the change comes back as it is. An older one
    gets its joined scores from the transcripts the run saved at that step.
    """
    step = int(record["step"])  # type: ignore[call-overload]
    scores = with_joined(
        record["dev_scores"],  # type: ignore[arg-type]
        step_outputs(run_dir, step),
    )
    fresh = selection.candidate(
        step=step,
        dev_scores=scores,
        casablanca_on=bool(record["casablanca_on"]),
        run=str(record.get("run", "")),
    )
    return {**record, **fresh}


def evaluate_dev(
    adapter: Adapter,
    dev: Mapping[str, Sequence[Clip]],
    batch_size: int,
    outputs_dir: Path | None = None,
    max_new_tokens: int = MAX_NEW_TOKENS,
) -> dict[str, dict[str, float]]:
    """WER and CER (in percent) of the model on each dev slice.

    `wer` and `cer` are the plain metric of the first runs. `joined_wer` and
    `joined_cer` are metric version 3, which the selection rule reads.
    """
    was_training = adapter.model.training
    adapter.model.eval()
    scores: dict[str, dict[str, float]] = {}
    for name, clips in dev.items():
        clips = list(clips)
        references = [clip.text for clip in clips]
        outputs = transcribe_clips(adapter, clips, batch_size, max_new_tokens)
        words, characters = wer(references, outputs), cer(references, outputs)
        scores[name] = {
            "wer": _percent(words.rate),
            "cer": _percent(characters.rate),
            **joined_scores(references, outputs),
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
            output_path(outputs_dir, name).write_text(
                "\n".join(lines) + "\n", encoding="utf-8"
            )
    adapter.model.train(was_training)
    return scores
