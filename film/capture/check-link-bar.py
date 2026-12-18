"""Looks for the browser's own link bar inside a recorded take.

    python3 check-link-bar.py <take.mp4> [<take.mp4> ...]

A desktop browser shows the address of a link in a small light blue bar at
the bottom left of its window while its mouse rests on that link. A phone has
no such bar, so a take that shows it is recorded again. The check reads a
strip of the bottom left corner four times a second and reports the times
at which the strip has the bar's colour. Prints one JSON line per file and
ends with status 1 if any file shows the bar. Needs numpy and ffmpeg.
"""

import json
import subprocess
import sys

import numpy as np

STRIP_WIDTH = 240
STRIP_HEIGHT = 12
SAMPLES_A_SECOND = 4


def size(path: str) -> tuple[int, int]:
    out = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=p=0",
            path,
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    width, height = out.strip().strip(",").split(",")[:2]
    return int(width), int(height)


def bar_times(path: str) -> list[float]:
    _, height = size(path)
    crop = f"crop={STRIP_WIDTH}:{STRIP_HEIGHT}:8:{height - STRIP_HEIGHT - 2}"
    raw = subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            path,
            "-vf",
            f"fps={SAMPLES_A_SECOND},{crop}",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ],
        capture_output=True,
        check=True,
    ).stdout
    frames = (
        np.frombuffer(raw, dtype=np.uint8)
        .reshape(-1, STRIP_HEIGHT, STRIP_WIDTH, 3)
        .astype(np.int16)
    )
    times = []
    for index, frame in enumerate(frames):
        red, green, blue = frame[..., 0], frame[..., 1], frame[..., 2]
        bar = (
            (blue > 235)
            & (blue - red > 25)
            & (red > 180)
            & (red < 230)
            & (green > 205)
            & (green < 240)
        )
        if bar.mean() > 0.45:
            times.append(index / SAMPLES_A_SECOND)
    return times


def main() -> int:
    seen = 0
    for path in sys.argv[1:]:
        times = bar_times(path)
        seen += bool(times)
        print(
            json.dumps(
                {
                    "file": path.rsplit("/", 1)[-1],
                    "link_bar_seen": bool(times),
                    "at_seconds": times[:40],
                }
            )
        )
    return 1 if seen else 0


if __name__ == "__main__":
    sys.exit(main())
