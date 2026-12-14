"""Draws the clips of the listener study from the Mixat test split.

The rule was written down before any model output for these clips was read,
and it uses nothing a model wrote. It only reads the dataset's own columns.

1. Start from the test split of `sqrk/mixat-tri` at revision
   ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed, 1,585 clips. The row number is
   the clip's position in the split, counted from 0, as on the benchmark page.
2. Keep a clip only if all of these hold:
   - Mixat labels its language "Arabic", not "CS" (mixed with English).
   - It lasts from 6 to 15 seconds.
   - Its reference transcript has at least 15 words.
   - Its English translation in the dataset is not empty.
   - It is not one of the 16 Mixat clips chosen for playback before the study
     or dropped from that list (rows 225, 455, 564, 565, 589, 598, 636, 739,
     757, 767, 955, 1035, 1314, 1382, 1490, 1558). Those were picked by
     reading model outputs, so they cannot be part of a fair draw.
3. Rank the kept clips by the SHA-256 hash of the text
   "rawi-study-2026-12-17:" followed by the row number, lowest first.
4. The study takes the first 10. A clip is passed over, and the next one in
   the ranking taken, only if its audio starts or ends in the middle of a
   word. Every clip passed over is listed with the reason.

Run from the eval folder, so uv finds a Python environment:

    cd eval
    UV_PYTHON=3.12 uv run --with pyarrow --with huggingface_hub \
        python ../apps/web/lib/study/tools/draw_clips.py --out <file>
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

REPO = "sqrk/mixat-tri"
REVISION = "ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed"
SALT = "rawi-study-2026-12-17:"
MIN_SECONDS = 6.0
MAX_SECONDS = 15.0
MIN_WORDS = 15
ALREADY_CHOSEN = frozenset(
    {
        225,
        455,
        564,
        565,
        589,
        598,
        636,
        739,
        757,
        767,
        955,
        1035,
        1314,
        1382,
        1490,
        1558,
    }
)
COLUMNS = ["transcript", "translation", "language", "duration_ms"]


def rank_key(row: int) -> str:
    """The hash that orders the kept clips: lowest first."""
    return hashlib.sha256(f"{SALT}{row}".encode("ascii")).hexdigest()


def eligible(row: int, record: dict) -> bool:
    seconds = record["duration_ms"] / 1000
    return (
        record["language"] == "Arabic"
        and MIN_SECONDS <= seconds <= MAX_SECONDS
        and len(record["transcript"].split()) >= MIN_WORDS
        and bool((record["translation"] or "").strip())
        and row not in ALREADY_CHOSEN
    )


def ranked(records: list[dict]) -> list[dict]:
    kept = [
        {
            "row": row,
            "seconds": round(record["duration_ms"] / 1000, 3),
            "words": len(record["transcript"].split()),
            "hash": rank_key(row),
        }
        for row, record in enumerate(records)
        if eligible(row, record)
    ]
    return sorted(kept, key=lambda item: item["hash"])


def read_split() -> list[dict]:
    import pyarrow.parquet as pq
    from huggingface_hub import HfFileSystem

    fs = HfFileSystem()
    paths = sorted(fs.glob(f"datasets/{REPO}@{REVISION}/data/test-*.parquet"))
    records: list[dict] = []
    for path in paths:
        with fs.open(path, "rb") as handle:
            records.extend(pq.ParquetFile(handle).read(columns=COLUMNS).to_pylist())
    if len(records) != 1585:
        raise SystemExit(
            f"Expected 1585 clips in the test split, found {len(records)}."
        )
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--out", type=Path, required=True, help="JSON file to write the ranking to"
    )
    parser.add_argument(
        "--top", type=int, default=20, help="how many ranked clips to keep in the file"
    )
    args = parser.parse_args()
    order = ranked(read_split())
    result = {
        "dataset": REPO,
        "revision": REVISION,
        "salt": SALT,
        "eligible": len(order),
        "ranked": order[: args.top],
    }
    args.out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    print(f"{len(order)} clips kept; the first {args.top} are in {args.out}")


if __name__ == "__main__":
    main()
