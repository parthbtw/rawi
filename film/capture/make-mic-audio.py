"""Builds the sound file that is fed into the browser's microphone for a take.

    python make-mic-audio.py <out.wav> <clip> [<clip> ...]
        [--lead 0.8] [--gap 1.2] [--tail 45] [--fade-ms 10]

A clip is a WAV file, or a stretch of one written as file.wav@from:to in
seconds, for example mixat-test-00565.wav@0:4.9. A stretch ends with a short
fade out so that the cut makes no click.

The clips are the app's own saved samples, unchanged apart from resampling to
48 kHz mono 16 bit (ffmpeg, soxr) and, for a stretch, the cut and its fade.
Before the first clip, between clips and after the last one the file holds
very quiet noise, about 60 dB below full scale, which is the level of the
quietest moments inside the Mixat clips themselves. It is there because a
real microphone always hears a little room noise, and the app reads audio
that is exactly zero for 3 seconds as a microphone the phone has muted.

The file is never committed: the Mixat audio stays out of git.
Prints where each clip sits in the file, in seconds.
"""

import argparse
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

RATE = 48_000
NOISE_DB = -60.0


def read_48k(clip: Path) -> np.ndarray:
    with tempfile.TemporaryDirectory() as work:
        out = Path(work) / "clip.wav"
        resample = f"aresample={RATE}:resampler=soxr:precision=28"
        command = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(clip)]
        command += ["-ac", "1", "-af", resample, "-c:a", "pcm_s16le", str(out)]
        subprocess.run(command, check=True)
        with wave.open(str(out), "rb") as source:
            assert source.getframerate() == RATE
            assert source.getnchannels() == 1
            assert source.getsampwidth() == 2
            frames = source.readframes(source.getnframes())
            return np.frombuffer(frames, dtype="<i2").copy()


def stretch(
    samples: np.ndarray, start: float, end: float, fade_ms: float
) -> np.ndarray:
    """The samples from start to end, in seconds, with a fade out at the end."""
    cut = samples[round(start * RATE) : round(end * RATE)].astype(np.float64)
    fade = min(len(cut), round(fade_ms * RATE / 1000))
    if fade:
        cut[-fade:] *= np.linspace(1.0, 0.0, fade)
    return np.round(cut).astype("<i2")


def quiet_noise(seconds: float, generator: np.random.Generator) -> np.ndarray:
    count = round(seconds * RATE)
    white = generator.standard_normal(count + 2000)
    # A gentle low pass, so it sounds like a room and not like hiss.
    shaped = np.empty_like(white)
    level = 0.0
    for index, value in enumerate(white):
        level = 0.94 * level + 0.06 * value
        shaped[index] = level
    shaped = shaped[2000:]
    shaped *= (10 ** (NOISE_DB / 20)) / np.sqrt(np.mean(shaped**2))
    # No sample may be exactly zero for long: a run of zeros is what the app
    # reads as a muted microphone.
    return np.round(shaped * 32768.0).astype("<i2")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out")
    parser.add_argument("clips", nargs="+")
    parser.add_argument("--lead", type=float, default=0.8)
    parser.add_argument("--gap", type=float, default=1.2)
    parser.add_argument("--tail", type=float, default=45.0)
    parser.add_argument("--fade-ms", type=float, default=10.0)
    options = parser.parse_args()

    generator = np.random.default_rng(20261219)
    parts = [quiet_noise(options.lead, generator)]
    layout = []
    position = len(parts[0])
    for index, wanted in enumerate(options.clips):
        name, _, span = wanted.partition("@")
        clip = read_48k(Path(name))
        entry = {"clip": Path(name).name}
        if span:
            start, end = (float(value) for value in span.split(":"))
            clip = stretch(clip, start, end, options.fade_ms)
            entry["clip_from_s"] = start
            entry["clip_to_s"] = end
            entry["fade_out_ms"] = options.fade_ms
        if index > 0:
            gap = quiet_noise(options.gap, generator)
            parts.append(gap)
            position += len(gap)
        entry["from_s"] = round(position / RATE, 4)
        entry["to_s"] = round((position + len(clip)) / RATE, 4)
        layout.append(entry)
        parts.append(clip)
        position += len(clip)
    parts.append(quiet_noise(options.tail, generator))
    samples = np.concatenate(parts)
    with wave.open(options.out, "wb") as target:
        target.setnchannels(1)
        target.setsampwidth(2)
        target.setframerate(RATE)
        target.writeframes(samples.tobytes())
    longest_zero_run = 0
    run = 0
    for value in samples == 0:
        run = run + 1 if value else 0
        longest_zero_run = max(longest_zero_run, run)
    report = {
        "file": Path(options.out).name,
        "rate": RATE,
        "channels": 1,
        "seconds": round(len(samples) / RATE, 4),
        "lead_in_s": options.lead,
        "gap_s": options.gap,
        "tail_s": options.tail,
        "quiet_noise_db": NOISE_DB,
        "clips": layout,
        "longest_run_of_exact_zero_ms": round(1000 * longest_zero_run / RATE, 2),
    }
    json.dump(report, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
