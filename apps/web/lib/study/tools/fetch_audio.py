"""Writes study clips of the Mixat test split as WAV files.

Each clip is one whole row of the test split of `sqrk/mixat-tri` at revision
ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed, mixed down to mono 16 bit WAV at
its own sample rate and otherwise unchanged, the same way as the clips of
the clip page. Only the row groups that hold the asked rows are read.

    cd eval
    UV_PYTHON=3.12 uv run --with pyarrow --with huggingface_hub \
        --with soundfile --with numpy \
        python ../apps/web/lib/study/tools/fetch_audio.py --out <folder> 1191 17 ...

The files are named mixat-test-NNNNN.wav. They never go into git.
"""

from __future__ import annotations

import argparse
import io
from pathlib import Path

REPO = "sqrk/mixat-tri"
REVISION = "ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed"
SPLIT_SIZE = 1585


def main() -> None:
    import pyarrow.parquet as pq
    import soundfile as sf
    from huggingface_hub import HfFileSystem

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("rows", type=int, nargs="+")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    fs = HfFileSystem()
    files = []
    start = 0
    for path in sorted(fs.glob(f"datasets/{REPO}@{REVISION}/data/test-*.parquet")):
        parquet = pq.ParquetFile(fs.open(path, "rb"))
        files.append((start, parquet))
        start += parquet.metadata.num_rows
    if start != SPLIT_SIZE:
        raise SystemExit(
            f"Expected {SPLIT_SIZE} clips in the test split, found {start}."
        )

    for row in args.rows:
        first, parquet = next(
            (s, p) for s, p in files if s <= row < s + p.metadata.num_rows
        )
        local = row - first
        offset = 0
        for group in range(parquet.num_row_groups):
            size = parquet.metadata.row_group(group).num_rows
            if offset <= local < offset + size:
                table = parquet.read_row_group(group, columns=["audio"])
                record = table.slice(local - offset, 1).to_pylist()[0]
                audio, rate = sf.read(
                    io.BytesIO(record["audio"]["bytes"]),
                    dtype="float32",
                    always_2d=True,
                )
                target = args.out / f"mixat-test-{row:05d}.wav"
                sf.write(target, audio.mean(axis=1), rate, subtype="PCM_16")
                print(f"{target.name}: {len(audio) / rate:.3f} s at {rate} Hz")
                break
            offset += size


if __name__ == "__main__":
    main()
