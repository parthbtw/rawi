"""Sets the study clips to one even volume for playback on a phone.

The clips of the draw differ by about 7 dB in loudness and sit well below
the level phones play podcasts at, so the quietest are hard to hear. This
writes a copy of each clip at -18 LUFS: one fixed gain per clip, then a
look-ahead limiter, run on a four times oversampled signal, that holds the
rare loudest peaks under -2 dB true peak. Each copy keeps its sample rate,
length and timing, mono 16 bit, with no metadata. The words are unchanged.

    python3 apps/web/lib/study/tools/level_clips.py <clips folder> <out folder>

Needs ffmpeg with the ebur128 and alimiter filters. The copies go to the
study folder of the clip store, with CREDITS.txt. They never go into git.
"""

from __future__ import annotations

import argparse
import re
import subprocess
from pathlib import Path

TARGET_LUFS = -18.0
LIMIT_DB = -2.0
TOLERANCE_LU = 0.2
CLIPS = ["heritage-2"] + [
    f"mixat-test-{row:05d}"
    for row in (1191, 17, 163, 1370, 164, 137, 668, 994, 943, 87)
]


def measure(path: Path) -> tuple[float, float]:
    """Integrated loudness in LUFS and true peak in dBTP."""
    out = subprocess.run(
        [
            "ffmpeg",
            "-nostats",
            "-hide_banner",
            "-i",
            str(path),
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stderr
    summary = out[out.rfind("Summary:") :]
    loudness = re.search(r"I:\s+(-?[\d.]+) LUFS", summary)
    peak = re.search(r"Peak:\s+(-?[\d.]+) dBFS", summary)
    if not loudness or not peak:
        raise SystemExit(f"Could not measure {path}.")
    return float(loudness.group(1)), float(peak.group(1))


def sample_rate(path: Path) -> int:
    out = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=sample_rate",
            "-of",
            "csv=p=0",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return int(out.strip())


def level(source: Path, target: Path, gain_db: float) -> None:
    rate = sample_rate(source)
    limit = 10 ** (LIMIT_DB / 20)
    chain = (
        f"aresample={rate * 4},volume={gain_db:.2f}dB,"
        f"alimiter=limit={limit:.4f}:attack=5:release=50:level=false:latency=true,"
        f"aresample={rate}"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-i",
            str(source),
            "-af",
            chain,
            "-ar",
            str(rate),
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            "-map_metadata",
            "-1",
            "-fflags",
            "+bitexact",
            "-flags:a",
            "+bitexact",
            str(target),
        ],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("clips", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    for name in CLIPS:
        source, target = args.clips / f"{name}.wav", args.out / f"{name}.wav"
        before, peak_before = measure(source)
        gain = TARGET_LUFS - before
        # The limiter takes a little loudness off the peaks, so the gain is
        # corrected until the copy lands on the target.
        for _ in range(4):
            level(source, target, gain)
            after, peak_after = measure(target)
            if abs(after - TARGET_LUFS) <= TOLERANCE_LU:
                break
            gain += TARGET_LUFS - after
        print(
            f"{name}: {before:.1f} LUFS, peak {peak_before:.1f} dBTP, "
            f"gain {gain:+.1f} dB -> {after:.1f} LUFS, peak {peak_after:.1f} dBTP"
        )


if __name__ == "__main__":
    main()
