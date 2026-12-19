"""The film's designed sounds, each computed from sines and noise.

Run `python -m rawi_sound.sfx --out DIR` to write every sound as a 48 kHz,
24 bit stereo WAV that peaks at -6 dBFS and starts on its first sample, and a
manifest that says what each one is and where its loudest point falls.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf

from . import instruments as ins
from .dsp import (
    bandpass,
    db_to_lin,
    fade_in,
    fade_out,
    highpass,
    lowpass,
    mtof,
    pan,
    rng,
    softclip,
    swept_noise,
)
from .grid import SR
from .measure import (
    first_sound,
    loudest_at,
    loudest_stretch_lufs,
    sample_peak_db,
    small_speaker_loss,
    true_peak_db,
)

PEAK = db_to_lin(-6.0)
# The manifest gives the loudness of the loudest stretch of this length.
LOUDEST_SECONDS = 0.4
LICENCE = "Original, synthesised in code for this film. No samples, no recordings."

# The six thread plucks walk up the scale the music is written in.
PLUCK_NOTES = [(62, "D4"), (65, "F4"), (67, "G4"), (69, "A4"), (72, "C5"), (74, "D5")]
PLUCK_LOW = [(50, "D3"), (57, "A3")]


def _stereo(x: np.ndarray) -> np.ndarray:
    return np.stack([x, x], axis=1) if x.ndim == 1 else x


def _trim(x: np.ndarray, floor_db: float = -78.0) -> np.ndarray:
    """Cut the silent end off and close with a short fade."""
    x = _stereo(x)
    level = np.abs(x).max(axis=1)
    top = float(level.max())
    over = np.flatnonzero(level > top * db_to_lin(floor_db))
    end = min(len(x), int(over[-1]) + int(0.01 * SR)) if len(over) else len(x)
    return fade_out(x[:end], int(0.008 * SR))


# The film's cue sheet was written against these lengths, in samples. The
# sounds below were rebuilt to carry on small speakers, and a file must not
# change its length under a cue that is already placed.
HELD_LENGTH = {
    "stamp-01": 22602,
    "stamp-02": 22686,
    "low-hit-01": 43094,
    "low-hit-02": 67098,
    "low-hit-03": 105483,
    "tap-01": 6636,
    "tap-02": 6873,
}


def _finish(x: np.ndarray, trim: bool = True, hold: str = "") -> np.ndarray:
    """Set the peak to -6 dBFS. With `hold`, keep the length that name had."""
    if hold:
        x = _stereo(x)
        samples = HELD_LENGTH[hold]
        if len(x) < samples:
            x = np.concatenate([x, np.zeros((samples - len(x), 2))])
        x = fade_out(x[:samples], int(0.008 * SR))
    else:
        x = _trim(x) if trim else _stereo(x)
    return x * (PEAK / float(np.max(np.abs(x))))


def thread_pluck(midi: float) -> np.ndarray:
    """The thread being touched: one string, dry, round and warm."""
    x = ins.pluck(midi, vel=0.82, dur=3.2, course=0.8, beta=0.19, seed=7)
    return _finish(x)


def weave_tick(i: int) -> np.ndarray:
    """A very soft, short tick, like a shuttle or a needle. Eight of them."""
    r = rng(2000 + i)
    n = int(0.11 * SR)
    t = np.arange(n) / SR
    f = [1850.0, 2240.0, 2620.0, 2060.0, 2950.0, 2400.0, 1700.0, 3200.0][i - 1]
    x = np.sin(2.0 * np.pi * f * t) * np.exp(-t / 0.004)
    x += 0.5 * np.sin(2.0 * np.pi * f * 1.52 * t) * np.exp(-t / 0.0025)
    x += 0.35 * np.sin(2.0 * np.pi * f * 0.41 * t) * np.exp(-t / 0.009)
    rub = bandpass(r.standard_normal(n), 2400.0, 6500.0, 2) * np.exp(-t / 0.006)
    x += 0.22 * rub / float(np.max(np.abs(rub)))
    x = lowpass(x, 6500.0, 1)
    x = fade_in(x, int(0.0003 * SR))
    return _finish(pan(x, 0.18 if i % 2 else -0.18))


def stamp(i: int) -> np.ndarray:
    """A soft, low rubber stamp coming down on paper. Two of them.

    The low thud is what a good speaker plays. The paper and the knock of the
    wooden handle sit between 500 and 2600 Hz, so a phone plays the stamp too.
    """
    r = rng(2100 + i)
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    low, top = (88.0, 150.0) if i == 1 else (76.0, 132.0)
    tau = 0.02
    phase = 2.0 * np.pi * (low * t + (top - low) * tau * (1.0 - np.exp(-t / tau)))
    x = np.sin(phase) * np.exp(-t / 0.05)
    x += 0.35 * np.sin(2.0 * phase) * np.exp(-t / 0.03)
    rubber = lowpass(r.standard_normal(n), 520.0, 2) * np.exp(-t / 0.012)
    paper = bandpass(r.standard_normal(n), 800.0, 2600.0, 2) * np.exp(-t / 0.018)
    desk = np.sin(2.0 * np.pi * 196.0 * t) * np.exp(-t / 0.035)
    x += 0.55 * rubber / float(np.max(np.abs(rubber)))
    x += 0.5 * paper / float(np.max(np.abs(paper)))
    x += 0.22 * desk
    handle = 520.0 if i == 1 else 458.0
    x += 0.45 * np.sin(2.0 * np.pi * handle * t + 0.6) * np.exp(-t / 0.022)
    x += 0.27 * np.sin(2.0 * np.pi * handle * 1.62 * t + 1.9) * np.exp(-t / 0.014)
    x = softclip(x * 1.3, 1.0)
    x = fade_in(x, int(0.0006 * SR))
    return _finish(x, hold=f"stamp-{i:02d}")


# The sheet of the paper sound lands this long before the end of the file.
PAPER_LANDS_BEFORE_END = 0.13


def paper_slide(i: int) -> np.ndarray:
    """A sheet sliding out of a printer, about 1.2 seconds. Two of them."""
    dur = 1.2 if i == 1 else 1.26
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = t / dur
    r = rng(2200 + i)
    centre = (2500.0 if i == 1 else 2200.0) * (1.0 + 0.55 * x)
    out = np.zeros((n, 2))
    for ch in range(2):
        hiss = swept_noise(centre, 1700.0, 2210 + i * 4 + ch)
        body = swept_noise(centre * 0.3, 380.0, 2230 + i * 4 + ch)
        out[:, ch] = hiss / np.std(hiss) + 0.12 * body / np.std(body)
    out = highpass(out, 450.0, 2)
    rollers = 1.0 + 0.22 * np.sin(2.0 * np.pi * (23.0 + 2.0 * i) * t + r.uniform(0, 6))
    grain = lowpass(r.standard_normal(n), 14.0, 2)
    rollers += 0.25 * grain / float(np.max(np.abs(grain)))
    env = np.minimum(1.0, t / 0.07) ** 1.5 * np.minimum(1.0, (dur - t) / 0.16) ** 1.2
    env *= 0.75 + 0.25 * x
    out = (out.T * (env * rollers)).T
    # The sheet lands: one soft flop just before the end.
    m = int(0.09 * SR)
    start = n - int(PAPER_LANDS_BEFORE_END * SR)
    flop = lowpass(r.standard_normal(m), 700.0, 2) * np.exp(
        -np.arange(m) / (0.014 * SR)
    )
    out[start : start + m] += pan(1.6 * flop / float(np.max(np.abs(flop))), 0.1)
    out[:, 0] *= 1.0 - 0.25 * x
    out[:, 1] *= 0.75 + 0.25 * x
    out = fade_in(out, int(0.002 * SR))
    return _finish(out)


def sfx_low_hit(size: int) -> np.ndarray:
    """A deep, short hit for a big number. Size 1 is small, 3 is large."""
    return _finish(ins.low_hit(size), hold=f"low-hit-{size:02d}")


WHOOSH = {
    1: (0.30, 0.245),
    2: (0.45, 0.375),
    3: (0.60, 0.50),
    4: (0.80, 0.67),
    5: (1.00, 0.84),
}


def whoosh(i: int) -> np.ndarray:
    """A soft move of air for a camera whip. The loudest point is near the end."""
    dur, peak_at = WHOOSH[i]
    n = round(dur * SR)
    t = np.arange(n) / SR
    up = np.clip(t / peak_at, 0.0, 1.0)
    down = np.clip((t - peak_at) / (dur - peak_at), 0.0, 1.0)
    centre = 320.0 * (2700.0 / 320.0) ** (up**1.4) * (1.0 - 0.45 * down)
    # A faint floor from the first sample, so there is no dead air at the head.
    env = (0.006 + 0.994 * up**2.6) * (1.0 - down) ** 2.2
    mid = swept_noise(centre, 520.0, 2300 + i)
    out = np.zeros((n, 2))
    for ch in range(2):
        side = swept_noise(centre * 1.15, 620.0, 2320 + i * 2 + ch)
        airy = swept_noise(centre * 2.2, 1400.0, 2340 + i * 2 + ch)
        out[:, ch] = mid + 0.7 * side + 0.28 * airy
    out = lowpass(out, 6200.0, 1)
    out = highpass(out, 110.0, 2)
    out = (out.T * env).T
    out = fade_in(out, int(0.002 * SR))
    return _finish(out, trim=False)


def rise(dur: float) -> np.ndarray:
    """A gentle rise that ends exactly on its last sample."""
    return _finish(ins.riser(dur, seed=3), trim=False)


def split() -> np.ndarray:
    """A frame splitting open: one clean crack, then a short shimmer."""
    r = rng(2400)
    n = int(1.1 * SR)
    t = np.arange(n) / SR
    crack = highpass(r.standard_normal(n), 1500.0, 2) * np.exp(-t / 0.0009)
    crack = crack / float(np.max(np.abs(crack)))
    crack += 0.7 * np.sin(2.0 * np.pi * 3100.0 * t) * np.exp(-t / 0.002)
    crack += 0.5 * np.sin(2.0 * np.pi * 4700.0 * t) * np.exp(-t / 0.0015)
    wood = bandpass(r.standard_normal(n), 380.0, 1300.0, 2) * np.exp(-t / 0.007)
    crack += 0.6 * wood / float(np.max(np.abs(wood)))
    low = np.sin(2.0 * np.pi * 150.0 * t) * np.exp(-t / 0.025)
    crack += 0.35 * low
    out = pan(crack, 0.0)
    for _ in range(18):
        f = r.uniform(2900.0, 9800.0)
        start = int(r.uniform(0.004, 0.03) * SR)
        m = n - start
        tt = np.arange(m) / SR
        ring = np.sin(2.0 * np.pi * f * tt + r.uniform(0, 6.28))
        ring *= np.exp(-tt / r.uniform(0.05, 0.22)) * np.minimum(1.0, tt / 0.004)
        out[start:] += pan(ring * r.uniform(0.14, 0.34), r.uniform(-0.9, 0.9))
    out = fade_in(out, int(0.0002 * SR))
    return _finish(out)


def tap(i: int) -> np.ndarray:
    """A soft finger tap on glass. Two of them.

    The pad of the finger is the low part. The short ring of the glass, near
    1400 and 2200 Hz, is what a phone speaker plays. Each tap uses the stroke
    that leaves it as loud as it was before the ring was added.
    """
    r = rng(2501 if i == 1 else 2692)
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    low, glass_a, glass_b = (
        (182.0, 1460.0, 2330.0) if i == 1 else (164.0, 1290.0, 2080.0)
    )
    x = np.sin(2.0 * np.pi * low * t) * np.exp(-t / 0.013)
    pad_noise = lowpass(r.standard_normal(n), 1800.0, 2) * np.exp(-t / 0.004)
    x += 0.6 * pad_noise / float(np.max(np.abs(pad_noise)))
    x += 0.36 * np.sin(2.0 * np.pi * glass_a * t) * np.exp(-t / 0.02)
    x += 0.2 * np.sin(2.0 * np.pi * glass_b * t) * np.exp(-t / 0.012)
    x = fade_in(x, int(0.0008 * SR))
    return _finish(x, hold=f"tap-{i:02d}")


def _soft_tone(midi: float, n: int) -> np.ndarray:
    t = np.arange(n) / SR
    f = mtof(midi)
    x = np.sin(2.0 * np.pi * f * t)
    x += 0.28 * np.sin(2.0 * np.pi * 2.0 * f * t + 0.5)
    x += 0.09 * np.sin(2.0 * np.pi * 3.0 * f * t + 1.1)
    x += 0.5 * np.sin(2.0 * np.pi * f * 1.004 * t + 2.0)
    return x


def open_swell() -> np.ndarray:
    """The diamond opening: two soft notes, a fifth apart, swelling. 0.7 s."""
    n = round(0.7 * SR)
    t = np.arange(n) / SR
    first = _soft_tone(62, n) * np.clip(t / 0.28, 0.0, 1.0) ** 1.15
    second = _soft_tone(69, n) * np.clip((t - 0.2) / 0.3, 0.0, 1.0) ** 1.8
    r = rng(2600)
    breath = bandpass(r.standard_normal(n), 4800.0, 9000.0, 2)
    breath = breath / float(np.max(np.abs(breath))) * np.clip(t / 0.5, 0.0, 1.0) ** 2
    close = np.clip((0.7 - t) / 0.17, 0.0, 1.0) ** 1.4
    out = pan(first, -0.25) + pan(second * 0.9, 0.25) + pan(breath * 0.12, 0.0)
    out = (out.T * close).T
    return _finish(out, trim=False)


def fold_swell() -> np.ndarray:
    """The diamond folding shut: the same two notes falling and closing. 0.4 s."""
    n = round(0.4 * SR)
    t = np.arange(n) / SR
    first = _soft_tone(69, n) * np.exp(-t / 0.085)
    late = np.clip((t - 0.1) / 0.012, 0.0, 1.0)
    second = _soft_tone(62, n) * late * np.exp(-np.maximum(t - 0.1, 0.0) / 0.075)
    out = pan(first * 0.9, 0.25) + pan(second, -0.2)
    out = fade_in(out, int(0.012 * SR))
    out = (out.T * np.clip((0.4 - t) / 0.05, 0.0, 1.0)).T
    return _finish(out, trim=False)


def catalogue() -> list[tuple[str, np.ndarray, str]]:
    """Every designed sound as (file stem, samples, one line note)."""
    items: list[tuple[str, np.ndarray, str]] = []
    for i, (midi, name) in enumerate(PLUCK_NOTES, start=1):
        note = f"One plucked string on {name}, dry and warm: the thread being touched."
        items.append((f"thread-pluck-{i:02d}", thread_pluck(midi), note))
    for i, (midi, name) in enumerate(PLUCK_LOW, start=1):
        note = f"Extra: the same plucked string an octave lower, on {name}."
        items.append((f"thread-pluck-low-{i:02d}", thread_pluck(midi), note))
    for i in range(1, 9):
        note = "A very soft, short tick, like a shuttle or a needle."
        items.append((f"weave-tick-{i:02d}", weave_tick(i), note))
    for i in (1, 2):
        items.append((f"stamp-{i:02d}", stamp(i), "A soft, low rubber stamp on paper."))
    for i in (1, 2):
        sheet = paper_slide(i)
        note = (
            "A sheet sliding out of a printer. Its soft landing starts at"
            f" {len(sheet) / SR - PAPER_LANDS_BEFORE_END:.2f} s."
        )
        items.append((f"paper-slide-{i:02d}", sheet, note))
    sizes = {1: "small", 2: "medium", 3: "large"}
    for i in (1, 2, 3):
        note = f"A deep, short hit for a big number, {sizes[i]}."
        items.append((f"low-hit-{i:02d}", sfx_low_hit(i), note))
    for i in range(1, 6):
        dur, peak_at = WHOOSH[i]
        note = (
            f"A soft move of air for a camera whip, {dur:.2f} s, loudest at "
            f"{peak_at:.3f} s. Place it so that point meets the cut."
        )
        items.append((f"whoosh-{i:02d}", whoosh(i), note))
    for dur in (2, 4):
        note = (
            f"A gentle rise over {dur} s ({dur // 2} bar{'s' if dur > 2 else ''}) that"
            " ends on its last sample. Place its end on the hit it leads to."
        )
        items.append((f"rise-{dur}s", rise(float(dur)), note))
    items.append(
        ("split-01", split(), "A clean crack and a short shimmer: a frame splits.")
    )
    for i in (1, 2):
        items.append((f"tap-{i:02d}", tap(i), "A soft finger tap on glass."))
    note = "The diamond opening: a soft two note swell, D then A, 0.7 s."
    items.append(("open-01", open_swell(), note))
    note = "The diamond folding shut: the same two notes falling, 0.4 s."
    items.append(("fold-01", fold_swell(), note))
    return items


def write_all(out_dir: Path) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for name, x, note in catalogue():
        path = out_dir / f"{name}.wav"
        sf.write(path, x, SR, subtype="PCM_24")
        small = small_speaker_loss(x, seconds=LOUDEST_SECONDS)
        rows.append(
            {
                "file": path.name,
                "what": note,
                "seconds": round(len(x) / SR, 4),
                "samples": len(x),
                "peak_dbfs": round(sample_peak_db(x), 2),
                "true_peak_dbtp": round(true_peak_db(x), 2),
                "loudest_at_seconds": round(loudest_at(x) / SR, 3),
                "first_sound_ms": round(first_sound(x, -60.0) / SR * 1000.0, 3),
                # How loud the sound is at its loudest, and how much of that
                # a laptop and a phone speaker stand-in take away.
                "loudest_400_ms_lufs": round(
                    loudest_stretch_lufs(x, seconds=LOUDEST_SECONDS), 1
                ),
                "on_a_laptop_db": small["laptop"],
                "on_a_phone_db": small["phone"],
                "licence": LICENCE,
            }
        )
    (out_dir / "sfx-manifest.json").write_text(json.dumps(rows, indent=2) + "\n")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    for row in write_all(args.out):
        print(
            f"{row['file']:26s} {row['seconds']:6.3f} s"
            f"  peak {row['peak_dbfs']:6.2f} dBFS"
            f"  loudest at {row['loudest_at_seconds']:6.3f} s"
            f"  first sound {row['first_sound_ms']:6.3f} ms"
            f"  {row['loudest_400_ms_lufs']:6.1f} LUFS"
            f"  laptop {row['on_a_laptop_db']:+5.1f}"
            f"  phone {row['on_a_phone_db']:+5.1f}"
        )


if __name__ == "__main__":
    main()
