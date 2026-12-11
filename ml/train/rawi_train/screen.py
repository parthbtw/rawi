"""Finds clips whose audio holds more speech than their transcript.

Some Mixat train clips run on after their transcript ends, or include a
second speaker who was not written down. Training on them teaches a model to
stop early, and scoring on them punishes a model for writing what was said.

The screen transcribes every clip of an allowed source with an unchanged
model and counts the words the model wrote that the transcript does not have.
It only ever reads the allowed training sources, never a test split.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

from rawi_eval import wer
from rawi_train.adapters import Adapter
from rawi_train.data import Clip

# The unchanged model used as the screener, pinned.
SCREEN_MODEL = "CohereLabs/cohere-transcribe-2.0-nano"
SCREEN_KIND = "cohere_asr_v2"
SCREEN_REVISION = "bb5db01cc62986c11ea68c7e141ca95a262cc35b"

# A clip is flagged when the screener wrote at least this many words that are
# not in the transcript, and those words are at least this share of it.
EXTRA_WORDS = 4
EXTRA_SHARE = 0.25


@dataclass(frozen=True)
class ScreenRow:
    id: str
    seconds: float
    reference_words: int
    substitutions: int
    deletions: int
    insertions: int

    @property
    def extra_speech(self) -> bool:
        return has_extra_speech(self.reference_words, self.insertions)


def has_extra_speech(reference_words: int, insertions: int) -> bool:
    """The rule that flags a clip as holding speech its transcript lacks."""
    return insertions >= EXTRA_WORDS and insertions >= EXTRA_SHARE * reference_words


def screen_clip(clip: Clip, output: str) -> ScreenRow:
    """Compare one transcript with what the screener wrote for its clip."""
    score = wer([clip.text], [output])
    return ScreenRow(
        id=clip.id,
        seconds=round(clip.duration, 2),
        reference_words=score.reference_length,
        substitutions=score.substitutions,
        deletions=score.deletions,
        insertions=score.insertions,
    )


def _batches(clips: Iterable[Clip | None], size: int) -> Iterator[list[Clip]]:
    batch: list[Clip] = []
    for clip in clips:
        if clip is None:
            continue
        batch.append(clip)
        if len(batch) == size:
            yield batch
            batch = []
    if batch:
        yield batch


def screen_clips(
    adapter: Adapter,
    clips: Iterable[Clip | None],
    output_path: Path,
    batch_size: int = 8,
) -> int:
    """Screen clips and append one JSON line per clip. Returns how many ran.

    Clips already in the output file are skipped, so a stopped screen carries
    on where it left off.
    """
    done: set[str] = set()
    if output_path.is_file():
        for line in output_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                done.add(json.loads(line)["id"])
    output_path.parent.mkdir(parents=True, exist_ok=True)
    adapter.model.eval()
    count = 0
    pending = (clip for clip in clips if clip is None or clip.id not in done)
    with output_path.open("a", encoding="utf-8") as handle:
        for batch in _batches(pending, batch_size):
            outputs = adapter.transcribe([clip.audio for clip in batch])
            for clip, output in zip(batch, outputs, strict=True):
                row = screen_clip(clip, output)
                record = {**row.__dict__, "output": output}
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
                count += 1
            handle.flush()
    return count
