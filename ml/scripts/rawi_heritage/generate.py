"""Voicing a manifest: one WAV file per clip, safe to stop and start again.

    <out>/<set>/<clip id>.wav
    <out>/<set>/index.jsonl
    <out>/ABOUT.txt

A clip whose file is already there is never requested twice, so a run that
was cut short carries on from the first missing clip.
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from rawi_heritage import LABEL
from rawi_heritage.manifest import ClipSpec, Sentence, clips
from rawi_heritage.tts import SynthesisError, Synthesizer, wav_seconds

INDEX = "index.jsonl"
ABOUT = "ABOUT.txt"
PROGRESS_EVERY = 20
# This many failures in a row means the service is not working. Stopping
# keeps a broken run from walking through every sentence.
EARLY_STOP = 5


class TooManyFailuresError(RuntimeError):
    """Text to speech failed too many clips in a row to be worth continuing."""


@dataclass
class Outcome:
    set_name: str
    wanted: int = 0
    made: int = 0
    kept: int = 0
    failed: list[tuple[str, str]] = field(default_factory=list)
    seconds: float = 0.0

    @property
    def complete(self) -> bool:
        return self.made + self.kept == self.wanted


def _write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("wb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def _saved_seconds(path: Path) -> float | None:
    """Length of a saved clip, or None if it is missing or not sound audio."""
    if not path.is_file():
        return None
    try:
        return wav_seconds(path.read_bytes())
    except (ValueError, RuntimeError):
        return None


def _index_row(clip: ClipSpec, path: Path, seconds: float) -> dict:
    return {
        "clip_id": clip.clip_id,
        "sentence_id": clip.sentence_id,
        "voice": clip.voice,
        "text": clip.text,
        "file": path.name,
        "seconds": round(seconds, 3),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "synthetic": True,
        "checked_by_native_speaker": False,
    }


def write_index(folder: Path, wanted: Sequence[ClipSpec]) -> list[dict]:
    """List every clip that has a sound file, in manifest order."""
    rows = []
    for clip in wanted:
        path = folder / clip.filename
        seconds = _saved_seconds(path)
        if seconds is not None:
            rows.append(_index_row(clip, path, seconds))
    text = "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)
    _write_atomic(folder / INDEX, text.encode("utf-8"))
    return rows


def generate(
    out: Path,
    set_name: str,
    sentences: Sequence[Sentence],
    synthesizer: Synthesizer,
    *,
    limit: int | None = None,
    log: Callable[[str], None] = print,
) -> Outcome:
    """Voice every clip of one manifest that has no file yet."""
    folder = out / set_name
    wanted = clips(sentences)
    if limit is not None:
        wanted = wanted[:limit]
    outcome = Outcome(set_name=set_name, wanted=len(wanted))
    _write_atomic(out / ABOUT, (LABEL + "\n").encode("utf-8"))
    streak = 0
    try:
        for position, clip in enumerate(wanted, 1):
            path = folder / clip.filename
            if _saved_seconds(path) is not None:
                outcome.kept += 1
                continue
            try:
                data = synthesizer.synthesize(clip.text, clip.voice)
            except SynthesisError as error:
                outcome.failed.append((clip.clip_id, str(error)))
                streak += 1
                if streak >= EARLY_STOP:
                    raise TooManyFailuresError(
                        f"stopped early, {streak} clips in a row failed. "
                        f"Last error: {error}"
                    ) from None
                continue
            streak = 0
            _write_atomic(path, data)
            outcome.made += 1
            if outcome.made % PROGRESS_EVERY == 0:
                log(f"    {position} of {len(wanted)} clips done")
    finally:
        rows = write_index(folder, wanted)
        outcome.seconds = sum(row["seconds"] for row in rows)
    return outcome
