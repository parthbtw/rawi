"""Turns a voice recording into the angle of the diamond over time.

It follows the app's voice meter (docs/design/logo.md): loudness in dBFS is
20 x log10(RMS); -55 dBFS or quieter is flat, -12 dBFS or louder is fully
open, a straight line in between; the angle follows a louder voice with a
time constant of 50 ms and falls back with 250 ms.

    python3 scripts/envelope.py voice.wav src/data/env-name.json

The JSON holds one angle in degrees for every 1/240 s. It is a loudness
curve, not audio.
"""

import json
import math
import sys
import wave

import numpy as np

RATE = 240
WINDOW_S = 0.030
FLOOR_DB = -55.0
CEILING_DB = -12.0
OPEN_ANGLE = 45.0
ATTACK_S = 0.050
RELEASE_S = 0.250


def read_mono(path: str) -> tuple[np.ndarray, int]:
    with wave.open(path, "rb") as w:
        channels = w.getnchannels()
        width = w.getsampwidth()
        rate = w.getframerate()
        raw = w.readframes(w.getnframes())
    if width == 2:
        data = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    elif width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        data = v.astype(np.float64) / float(1 << 23)
    elif width == 4:
        data = np.frombuffer(raw, dtype="<i4").astype(np.float64) / float(1 << 31)
    else:
        raise SystemExit(f"unsupported sample width {width}")
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, rate


def main() -> None:
    src, out = sys.argv[1], sys.argv[2]
    data, rate = read_mono(src)
    seconds = len(data) / rate
    steps = int(math.ceil(seconds * RATE)) + 1
    half = int(WINDOW_S * rate / 2)
    angles = []
    angle = 0.0
    dt = 1.0 / RATE
    for i in range(steps):
        centre = int(i * rate / RATE)
        chunk = data[max(0, centre - half) : centre + half]
        rms = float(np.sqrt(np.mean(chunk * chunk))) if len(chunk) else 0.0
        if rms > 0:
            db = 20.0 * math.log10(rms)
            level = min(1.0, max(0.0, (db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)))
        else:
            level = 0.0
        target = OPEN_ANGLE * level
        tau = ATTACK_S if target > angle else RELEASE_S
        angle += (target - angle) * (1.0 - math.exp(-dt / tau))
        angles.append(round(angle, 2))
    with open(out, "w", encoding="utf-8") as f:
        json.dump({"rate": RATE, "seconds": round(seconds, 4), "angle": angles}, f, separators=(",", ":"))
    print(f"{src}: {seconds:.2f} s, {len(angles)} steps, peak {max(angles):.1f} deg, mean {sum(angles) / len(angles):.1f} deg")


if __name__ == "__main__":
    main()
