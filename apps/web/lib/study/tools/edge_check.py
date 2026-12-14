"""Checks whether a study clip starts or ends in the middle of a word.

The rule of lib/study/README.md, step 4, made measurable: a clip fails when
its loudest 20 ms frame among the first three or the last three frames is
within 10 dB of its speech level, the 90th percentile of the loudness of all
its 20 ms frames. A clip that passes is still listened to by a person.

    cd eval
    UV_PYTHON=3.12 uv run --with soundfile --with numpy \
        python ../apps/web/lib/study/tools/edge_check.py <wav files>
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

FRAME_SECONDS = 0.02
EDGE_FRAMES = 3
WITHIN_DB = 10.0


def edge_levels(path: Path) -> dict:
    import numpy as np
    import soundfile as sf

    audio, rate = sf.read(path, dtype="float32", always_2d=True)
    mono = audio.mean(axis=1)
    frame = int(FRAME_SECONDS * rate)
    count = len(mono) // frame
    rms = np.sqrt((mono[: count * frame].reshape(count, frame) ** 2).mean(axis=1))
    rms = np.maximum(rms, 1e-9)
    speech = float(np.percentile(rms, 90))

    def relative(values) -> float:
        return round(float(20 * np.log10(values.max() / speech)), 1)

    start = relative(rms[:EDGE_FRAMES])
    end = relative(rms[-EDGE_FRAMES:])
    return {
        "clip": path.stem,
        "start_db": start,
        "end_db": end,
        "cut_at_start": start > -WITHIN_DB,
        "cut_at_end": end > -WITHIN_DB,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    print(json.dumps([edge_levels(path) for path in args.files], indent=1))


if __name__ == "__main__":
    main()
