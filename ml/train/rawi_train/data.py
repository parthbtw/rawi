"""Loads training clips and keeps them in a simple store on disk.

A store is a folder with two files: `manifest.jsonl` (one line per clip with
its id, source, text and position) and `audio.npy` (every clip as 16 kHz mono
samples, end to end). Stores live on the Colab disk and are never committed.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from rawi_train import guard
from rawi_train.audio import decode_audio, seconds
from rawi_train.config import (
    MAX_CLIP_SECONDS,
    MIN_CLIP_SECONDS,
    SAMPLE_RATE,
    SourceSpec,
    clip_id,
)
from rawi_train.text import training_text

MANIFEST = "manifest.jsonl"
AUDIO = "audio.npy"


@dataclass(frozen=True)
class Clip:
    """One training or dev clip: 16 kHz mono float32 audio and its text."""

    id: str
    source: str
    audio: np.ndarray
    text: str

    @property
    def duration(self) -> float:
        return seconds(self.audio)


def usable(duration: float, text: str) -> bool:
    """Whether a clip of this length and text can be trained on."""
    return MIN_CLIP_SECONDS <= duration <= MAX_CLIP_SECONDS and bool(text.strip())


def open_rows(source: SourceSpec, *, streaming: bool, token: str | None = None) -> Any:
    """Open the rows of one allowed source, with audio left as file bytes.

    Only the files of the allowed split are named, so no other split is
    listed or downloaded. `streaming` reads rows as they are needed, which
    lets the early check take a few clips without the full download.
    """
    guard.check_source(source)
    from datasets import Audio, load_dataset

    guard.check_load_arguments(source.repo, source.split, source.data_files)
    rows = load_dataset(
        source.repo,
        data_files={source.split: source.data_files},
        split=source.split,
        revision=source.revision,
        streaming=streaming,
        token=token,
    )
    return rows.cast_column("audio", Audio(decode=False))


def _audio_bytes(audio: Mapping[str, object]) -> bytes:
    data = audio.get("bytes")
    if isinstance(data, bytes):
        return data
    path = audio.get("path")
    if isinstance(path, str) and Path(path).is_file():
        return Path(path).read_bytes()
    raise ValueError("A row has no audio bytes.")


def clips_from_rows(
    source: SourceSpec, rows: Iterable[Mapping[str, object]]
) -> Iterator[Clip | None]:
    """Decode rows into clips, in row order. An unusable row gives None."""
    for index, row in enumerate(rows):
        text = training_text(source, str(row[source.text_column] or ""))
        listed = float(row[source.duration_column] or 0) * source.duration_unit
        # The listed length is checked first so a clip that is far too long
        # or too short is not decoded at all.
        if not usable(listed, text):
            yield None
            continue
        audio = decode_audio(_audio_bytes(row["audio"]))
        if not usable(seconds(audio), text):
            yield None
            continue
        yield Clip(id=clip_id(source, index), source=source.key, audio=audio, text=text)


def first_clips(
    source: SourceSpec, count: int, *, token: str | None = None
) -> list[Clip]:
    """The first `count` usable clips of a source, read by streaming."""
    rows = open_rows(source, streaming=True, token=token)
    # A few rows more than needed are read, to allow for unusable clips.
    clips = [
        clip
        for clip in clips_from_rows(source, rows.take(count * 2 + 8))
        if clip is not None
    ]
    return clips[:count]


def save_store(folder: Path, clips: Sequence[Clip]) -> None:
    """Write clips to a store folder, replacing what was there."""
    folder.mkdir(parents=True, exist_ok=True)
    lengths = [len(clip.audio) for clip in clips]
    audio = np.zeros(sum(lengths), dtype=np.int16)
    start = 0
    lines = []
    for clip, length in zip(clips, lengths, strict=True):
        scaled = np.clip(clip.audio, -1.0, 1.0) * 32767.0
        audio[start : start + length] = scaled.astype(np.int16)
        record = {
            "id": clip.id,
            "source": clip.source,
            "text": clip.text,
            "start": start,
            "length": length,
        }
        lines.append(json.dumps(record, ensure_ascii=False))
        start += length
    np.save(folder / AUDIO, audio)
    (folder / MANIFEST).write_text("\n".join(lines) + "\n", encoding="utf-8")


class ClipStore(Sequence[Clip]):
    """Clips read from a store folder. Audio stays on disk until it is used."""

    def __init__(self, folder: Path) -> None:
        text = (folder / MANIFEST).read_text(encoding="utf-8")
        self.records = [json.loads(line) for line in text.splitlines() if line]
        self._audio = np.load(folder / AUDIO, mmap_mode="r")

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int) -> Clip:  # type: ignore[override]
        record = self.records[index]
        start, length = record["start"], record["length"]
        audio = np.asarray(self._audio[start : start + length], dtype=np.float32)
        return Clip(
            id=record["id"],
            source=record["source"],
            audio=audio / 32767.0,
            text=record["text"],
        )

    @property
    def durations(self) -> list[float]:
        return [record["length"] / SAMPLE_RATE for record in self.records]


class ClipGroup(Sequence[Clip]):
    """Several stores read as one list of clips, in the order given."""

    def __init__(self, stores: Sequence[ClipStore]) -> None:
        self.stores = list(stores)
        self._starts = [0]
        for store in self.stores:
            self._starts.append(self._starts[-1] + len(store))

    def __len__(self) -> int:
        return self._starts[-1]

    def __getitem__(self, index: int) -> Clip:  # type: ignore[override]
        if index < 0 or index >= len(self):
            raise IndexError(index)
        for position, store in enumerate(self.stores):
            if index < self._starts[position + 1]:
                return store[index - self._starts[position]]
        raise IndexError(index)

    @property
    def durations(self) -> list[float]:
        return [seconds for store in self.stores for seconds in store.durations]

    @property
    def ids(self) -> list[str]:
        return [record["id"] for store in self.stores for record in store.records]


# Short made up lines for dry runs and tests. They are not from any dataset.
_SAMPLE_LINES = (
    "\N{ARABIC LETTER MEEM}\N{ARABIC LETTER REH}\N{ARABIC LETTER HAH}"
    "\N{ARABIC LETTER BEH}\N{ARABIC LETTER ALEF}",
    "\N{ARABIC LETTER HEH}\N{ARABIC LETTER LAM}\N{ARABIC LETTER ALEF} "
    "\N{ARABIC LETTER WAW}\N{ARABIC LETTER ALEF}\N{ARABIC LETTER LAM}"
    "\N{ARABIC LETTER LAM}\N{ARABIC LETTER HEH}",
    "\N{ARABIC LETTER HEH}\N{ARABIC LETTER THAL}\N{ARABIC LETTER ALEF} "
    "\N{ARABIC LETTER ALEF}\N{ARABIC LETTER LAM}[Business] "
    "\N{ARABIC LETTER ZAIN}\N{ARABIC LETTER YEH}\N{ARABIC LETTER NOON}",
    "\N{ARABIC LETTER SHEEN}\N{ARABIC LETTER KAF}\N{ARABIC LETTER REH}"
    "\N{ARABIC LETTER ALEF}",
)


def sample_clips(count: int = 8, seed: int = 0) -> list[Clip]:
    """Made up clips of tones and noise, for dry runs and tests only."""
    from rawi_train.config import SOURCES

    source = SOURCES["mixat_train"]
    rng = np.random.default_rng(seed)
    clips = []
    for index in range(count):
        length = int(SAMPLE_RATE * (0.8 + 0.3 * (index % 4)))
        time = np.arange(length) / SAMPLE_RATE
        tone = 0.2 * np.sin(2 * np.pi * (180 + 40 * index) * time)
        audio = (tone + 0.02 * rng.standard_normal(length)).astype(np.float32)
        text = training_text(source, _SAMPLE_LINES[index % len(_SAMPLE_LINES)])
        clips.append(
            Clip(id=f"sample-{index:05d}", source="sample", audio=audio, text=text)
        )
    return clips


def sample_source_clips(source_key: str, count: int, seed: int = 0) -> list[Clip]:
    """Made up clips with the ids of a real source, for dry runs and tests."""
    from rawi_train.config import SOURCES

    source = SOURCES[source_key]
    return [
        Clip(clip_id(source, index), source.key, clip.audio, clip.text)
        for index, clip in enumerate(sample_clips(count, seed))
    ]
