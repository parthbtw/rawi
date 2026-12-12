"""The dev slices: a fixed, seeded part of each corpus that is never trained on.

Checkpoints and base models are chosen on these clips, so they are held out
of training in every run. The lists of dev clip ids are committed in
`ml/train/data_lists`, next to the screen results they were drawn from.

A clip can be a dev clip only if it is usable (see `data.usable`) and the
screen did not flag it as holding more speech than its transcript. A dev
slice with such clips would punish a model for writing what was said.
"""

from __future__ import annotations

import csv
import hashlib
import json
from collections.abc import Iterable, Sequence
from pathlib import Path

from rawi_train.screen import ScreenRow

LISTS = Path(__file__).resolve().parents[1] / "data_lists"
DEV_SEED = 20261211
# About 8 % of Mixat train and 20 % of the Casablanca Emirati validation split.
DEV_COUNTS = {"mixat_train": 300, "casablanca_uae_validation": 163}
_COLUMNS = (
    "id",
    "seconds",
    "reference_words",
    "substitutions",
    "deletions",
    "insertions",
)


def _rank(seed: int, clip_id: str) -> str:
    return hashlib.sha256(f"{seed}:{clip_id}".encode()).hexdigest()


def choose_dev(eligible_ids: Iterable[str], count: int, seed: int) -> list[str]:
    """Pick `count` dev clips by ranking a hash of the seed and each clip id.

    The choice depends on nothing but the seed and the ids, so any machine and
    any Python version draws the same slice.
    """
    ranked = sorted(set(eligible_ids), key=lambda clip_id: _rank(seed, clip_id))
    if len(ranked) < count:
        raise ValueError(f"Only {len(ranked)} clips are eligible, {count} are needed.")
    return sorted(ranked[:count])


def screen_path(source_key: str, lists: Path = LISTS) -> Path:
    return lists / f"{source_key}.screen.tsv"


def dev_path(source_key: str, lists: Path = LISTS) -> Path:
    return lists / f"{source_key}.dev.txt"


def write_screen(path: Path, rows: Sequence[ScreenRow]) -> None:
    """Save screen results as numbers only: no transcript text is committed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, delimiter="\t", lineterminator="\n")
        writer.writerow(_COLUMNS)
        for row in sorted(rows, key=lambda row: row.id):
            writer.writerow([getattr(row, column) for column in _COLUMNS])


def read_screen(path: Path) -> dict[str, ScreenRow]:
    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle, delimiter="\t")
        rows = [
            ScreenRow(
                id=line["id"],
                seconds=float(line["seconds"]),
                reference_words=int(line["reference_words"]),
                substitutions=int(line["substitutions"]),
                deletions=int(line["deletions"]),
                insertions=int(line["insertions"]),
            )
            for line in reader
        ]
    return {row.id: row for row in rows}


def rows_from_screen_output(path: Path) -> list[ScreenRow]:
    """Read the JSON lines that `python -m rawi_train screen` writes."""
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            record = json.loads(line)
            rows.append(ScreenRow(**{column: record[column] for column in _COLUMNS}))
    return rows


def eligible_ids(screen: dict[str, ScreenRow]) -> list[str]:
    """Clips that may be trained on or used as dev clips."""
    return sorted(clip_id for clip_id, row in screen.items() if not row.extra_speech)


def read_dev_ids(source_key: str, lists: Path = LISTS) -> list[str]:
    text = dev_path(source_key, lists).read_text(encoding="utf-8")
    return [line.strip() for line in text.splitlines() if line.strip()]


def write_lists(source_key: str, rows: Sequence[ScreenRow], lists: Path = LISTS) -> int:
    """Write the screen table and the dev id list of one source."""
    write_screen(screen_path(source_key, lists), rows)
    screen = read_screen(screen_path(source_key, lists))
    chosen = choose_dev(eligible_ids(screen), DEV_COUNTS[source_key], DEV_SEED)
    dev_path(source_key, lists).write_text("\n".join(chosen) + "\n", encoding="utf-8")
    return len(chosen)
