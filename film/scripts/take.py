#!/usr/bin/env python3
"""Cuts a capture of the live app into one picture for each of its frames.

    python3 scripts/take.py <capture.mp4> <name> [first-last ...]

The pictures go to public/captures/takes/<name>/f00000.jpg and so on, named
by the capture's own frame numbers, so the film can show any stretch of the
capture frame for frame at its true speed. With no stretches the whole
capture is cut. The pictures stay out of git.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TAKES = os.path.join(HERE, "..", "public", "captures", "takes")


def main():
    capture, name = sys.argv[1], sys.argv[2]
    out = os.path.join(TAKES, name)
    os.makedirs(out, exist_ok=True)
    stretches = [tuple(int(x) for x in a.split("-")) for a in sys.argv[3:]]
    if not stretches:
        count = int(
            subprocess.run(
                ["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", capture],
                capture_output=True,
                text=True,
                check=True,
            ).stdout.strip()
        )
        stretches = [(0, count - 1)]
    for first, last in stretches:
        subprocess.run(
            [
                "ffmpeg", "-v", "error", "-y", "-i", capture,
                "-vf", f"select='between(n\\,{first}\\,{last})'", "-vsync", "0",
                "-q:v", "2", "-start_number", str(first), os.path.join(out, "f%05d.jpg"),
            ],
            check=True,
        )
        print(f"{name}: frames {first} to {last}")
    print(len(os.listdir(out)), "pictures in", os.path.normpath(out))


if __name__ == "__main__":
    main()
