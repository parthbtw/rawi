"""The film's instruments, all synthesised here from sines and noise.

Nothing is sampled and nothing is recorded: every sound is computed, so the
whole score is original and needs no licence from anyone.

- pluck: one plucked string, built partial by partial (a short, warm string
  with a paired course, in the manner of a lute family instrument).
- dum, tek, ka: a hand played frame drum, from the modes of a round skin.
- strings, pad: a small string group and a dark held pad, from wavetables.
- bass, thump, low_hit, click, shaker, clap, jingle: the low end and the pulse.

Every function returns float64 samples at 48 kHz whose first sample is the
start of the sound. Mono sounds have shape (n,), stereo sounds (n, 2).
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np

from .dsp import (
    bandpass,
    fade_in,
    fade_out,
    highpass,
    lowpass,
    mtof,
    pan,
    rng,
    soft_knee,
    softclip,
    swept_noise,
)
from .grid import SR

TABLE = 4096


def _gauss(x: np.ndarray, width: float) -> np.ndarray:
    return np.exp(-0.5 * (x / width) ** 2)


def _decaying_partials(
    n: int,
    freqs: np.ndarray,
    amps: np.ndarray,
    rates: np.ndarray,
    warp: np.ndarray | None = None,
) -> np.ndarray:
    """Sum of sine partials that each die away at their own rate.

    A partial stops being computed once it is 90 dB down, which keeps long low
    notes cheap. `warp` is an optional time axis (seconds) used for the phase,
    which lets the pitch start a touch sharp and settle.
    """
    out = np.zeros(n)
    t = np.arange(n) / SR
    phase_t = t if warp is None else warp
    for f, a, rate in zip(freqs, amps, rates, strict=True):
        if a == 0.0 or f >= 0.45 * SR:
            continue
        m = min(n, int(10.4 / rate * SR) + 1)
        out[:m] += a * np.exp(-rate * t[:m]) * np.sin(2.0 * np.pi * f * phase_t[:m])
    return out


def _string_body(f: np.ndarray) -> np.ndarray:
    """How strongly the sound box passes each frequency: warm, not bright."""
    w = 1.0 + 0.9 * _gauss(np.log2(f / 230.0), 0.55)
    w += 0.45 * _gauss(np.log2(f / 950.0), 0.45)
    w *= 1.0 / np.sqrt(1.0 + (f / 5500.0) ** 4)
    w *= 1.0 / np.sqrt(1.0 + (70.0 / f) ** 4)
    return w


@lru_cache(maxsize=4096)
def pluck(
    midi: float,
    vel: float = 0.8,
    dur: float = 3.0,
    mute: float = 0.0,
    bright: float = 0.0,
    course: float = 1.6,
    beta: float = 0.16,
    seed: int = 0,
) -> np.ndarray:
    """One plucked string. Mono.

    midi    pitch as a MIDI note number (fractions allowed)
    vel     how hard it is plucked, 0 to 1: harder is louder and brighter
    dur     length of the rendered sound in seconds
    mute    0 rings freely, 1 is a tight palm mute
    bright  extra brightness, -1 to 1
    course  detune in cents between the two strings of the pair (0 = one string)
    beta    where along the string it is plucked (0.5 is the middle)
    """
    f0 = mtof(midi)
    n = int(dur * SR)
    t = np.arange(n) / SR
    # A plucked string starts a few cents sharp and settles as it calms down.
    eps, tau = 0.0022 * vel, 0.05
    warp = t + eps * tau * (1.0 - np.exp(-t / tau))
    count = max(1, int(min(10_000.0, 0.45 * SR) / f0))
    k = np.arange(1, count + 1)
    fk = f0 * k * np.sqrt(1.0 + 6e-5 * k * k)
    slope = 1.4 - 0.45 * vel - 0.25 * bright
    amps = np.sin(np.pi * k * beta) / k**slope * _string_body(fk)
    t60 = 1.9 * (261.6 / f0) ** 0.25
    rates = (6.91 / t60) * (1.0 + 0.5 * (fk / 1000.0) + 0.9 * (fk / 1000.0) ** 2)
    if mute > 0.0:
        rates = rates * (1.0 + 10.0 * mute) + 30.0 * mute
    # The second string of the pair is quieter and dies a little sooner, so the
    # two beat gently against each other and never cancel.
    pair = ((-course, 1.0, 1.0), (course, 0.55, 1.15)) if course else ((0.0, 1.0, 1.0),)
    out = np.zeros(n)
    for cents, level, faster in pair:
        ratio = 2.0 ** (cents / 1200.0)
        out += level * _decaying_partials(n, fk * ratio, amps, rates * faster, warp)
    out = out / max(float(np.max(np.abs(out))), 1e-9)
    # The plectrum: a few milliseconds of soft noise, then a small knock of
    # the sound box.
    r = rng(seed + int(midi * 7))
    m = min(n, int(0.03 * SR))
    pick = bandpass(r.standard_normal(m), 1400.0, 5200.0, 2)
    pick *= np.exp(-np.arange(m) / (0.0022 * SR))
    pick = pick / max(float(np.max(np.abs(pick))), 1e-9)
    out[:m] += pick * (0.05 + 0.09 * vel) * (1.0 - 0.6 * mute)
    m = min(n, int(0.2 * SR))
    tt = t[:m]
    knock = np.sin(2.0 * np.pi * 108.0 * tt) * np.exp(-tt / 0.028)
    knock += 0.6 * np.sin(2.0 * np.pi * 193.0 * tt) * np.exp(-tt / 0.019)
    out[:m] += knock * 0.045 * vel
    # Round off the first spike, the way a soft compressor would, so the note
    # keeps its body when it sits in the mix.
    out = np.tanh(1.8 * out) / np.tanh(1.8)
    out = fade_in(out, int(0.0004 * SR))
    out = fade_out(out, int(0.02 * SR))
    return out * (0.25 + 0.75 * vel**1.4)


# Modes of an ideal round skin, as ratios of the lowest one.
_SKIN = np.array([1.0, 1.593, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.600, 4.060])


@lru_cache(maxsize=256)
def dum(vel: float = 0.9, var: int = 0, tune: float = 45.0) -> np.ndarray:
    """The low stroke of a frame drum, struck in the middle of the skin. Mono."""
    dur = 1.0
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = rng(100 + var)
    f0 = mtof(tune) * (1.0 + 0.004 * (var % 3 - 1))
    # A middle stroke favours the round, centred modes.
    amps = np.array([1.0, 0.26, 0.10, 0.44, 0.09, 0.07, 0.05, 0.04, 0.15, 0.04])
    amps = amps * (1.0 + 0.12 * r.uniform(-1, 1, len(amps)))
    t60 = np.array([0.52, 0.30, 0.22, 0.27, 0.16, 0.14, 0.12, 0.10, 0.13, 0.08])
    # The skin is tighter while it is stretched by the hit, so the pitch falls.
    tau = 0.02
    warp = t + 0.11 * vel * tau * (1.0 - np.exp(-t / tau))
    out = _decaying_partials(n, f0 * _SKIN, amps, 6.91 / t60, warp)
    m = int(0.05 * SR)
    thud = lowpass(r.standard_normal(m), 850.0, 2) * np.exp(
        -np.arange(m) / (0.006 * SR)
    )
    slap = bandpass(r.standard_normal(m), 1500.0, 4200.0, 2)
    slap *= np.exp(-np.arange(m) / (0.0035 * SR))
    out = out / float(np.max(np.abs(out)))
    out[:m] += 0.30 * thud / float(np.max(np.abs(thud)))
    out[:m] += 0.07 * vel * slap / float(np.max(np.abs(slap)))
    out = np.tanh(1.7 * out) / np.tanh(1.7)
    out = fade_in(out, int(0.0006 * SR))
    out = fade_out(out, int(0.05 * SR))
    return out * (0.3 + 0.7 * vel**1.3)


@lru_cache(maxsize=256)
def tek(vel: float = 0.8, var: int = 0, soft: bool = False) -> np.ndarray:
    """The bright edge stroke of a frame drum. `soft` gives the ghost stroke."""
    dur = 0.35
    n = int(dur * SR)
    r = rng(200 + var + (50 if soft else 0))
    scale = (0.93 if soft else 1.0) * (1.0 + 0.012 * (var % 4 - 1.5))
    freqs = np.array([470.0, 705.0, 1030.0, 1520.0, 2090.0, 2850.0, 3700.0]) * scale
    amps = np.array([1.0, 0.85, 0.62, 0.46, 0.3, 0.18, 0.08])
    amps = amps * (1.0 + 0.15 * r.uniform(-1, 1, len(amps)))
    t60 = np.array([0.13, 0.11, 0.085, 0.07, 0.055, 0.04, 0.03])
    if soft:
        amps = amps * np.array([1.0, 0.8, 0.5, 0.32, 0.18, 0.08, 0.03])
        t60 = t60 * 0.8
    out = _decaying_partials(n, freqs, amps, 6.91 / t60)
    out = out / float(np.max(np.abs(out)))
    m = int(0.04 * SR)
    hi = 5200.0 if soft else 7500.0
    snap = bandpass(r.standard_normal(m), 1900.0, hi, 2)
    snap *= np.exp(-np.arange(m) / (0.0045 * SR))
    out[:m] += (0.32 if soft else 0.5) * snap / float(np.max(np.abs(snap)))
    out = fade_in(out, int(0.0004 * SR))
    out = fade_out(out, int(0.03 * SR))
    gain = 0.55 if soft else 1.0
    out = np.tanh(1.5 * out / float(np.max(np.abs(out)))) / np.tanh(1.5)
    return out * gain * (0.3 + 0.7 * vel**1.3)


@lru_cache(maxsize=64)
def shaker(vel: float = 0.6, var: int = 0) -> np.ndarray:
    """One soft shake: a short breath of high noise. Mono."""
    n = int(0.12 * SR)
    r = rng(300 + var)
    x = bandpass(r.standard_normal(n), 4800.0, 10_500.0, 2)
    rise = int(0.007 * SR)
    env = np.exp(-np.maximum(np.arange(n) - rise, 0) / (0.017 * SR))
    env[:rise] *= np.linspace(0.0, 1.0, rise) ** 1.5
    x = x * env
    return fade_out(x / float(np.max(np.abs(x))), int(0.01 * SR)) * vel


@lru_cache(maxsize=64)
def jingle(vel: float = 0.6, var: int = 0) -> np.ndarray:
    """A small pair of brass discs, as on the rim of a hand drum. Mono."""
    n = int(0.28 * SR)
    t = np.arange(n) / SR
    r = rng(400 + var)
    freqs = r.uniform(5200.0, 11_500.0, 14)
    amps = r.uniform(0.4, 1.0, 14)
    rates = 6.91 / r.uniform(0.06, 0.2, 14)
    out = _decaying_partials(n, freqs, amps, rates)
    hiss = highpass(r.standard_normal(n), 6000.0, 2) * np.exp(-t / 0.02)
    out = out / float(np.max(np.abs(out))) + 0.5 * hiss / float(np.max(np.abs(hiss)))
    out = fade_in(out, int(0.001 * SR))
    return fade_out(out / float(np.max(np.abs(out))), int(0.02 * SR)) * vel


@lru_cache(maxsize=64)
def clap(vel: float = 0.6, var: int = 0) -> np.ndarray:
    """A few hands clapping softly together. Stereo."""
    n = int(0.3 * SR)
    r = rng(500 + var)
    out = np.zeros((n, 2))
    for i in range(5):
        start = int(r.uniform(0.0, 0.016) * SR) if i else 0
        m = n - start
        burst = bandpass(r.standard_normal(m), 950.0, 2600.0, 2)
        tail = r.uniform(0.008, 0.016)
        burst *= np.exp(-np.arange(m) / (tail * SR))
        burst = burst / float(np.max(np.abs(burst))) * r.uniform(0.6, 1.0)
        out[start:] += pan(burst, r.uniform(-0.7, 0.7))
    out = fade_in(out, int(0.0005 * SR))
    out = fade_out(out, int(0.03 * SR))
    return out / float(np.max(np.abs(out))) * vel


@lru_cache(maxsize=64)
def thump(vel: float = 0.8, soft: bool = False) -> np.ndarray:
    """The pulse: a short, round, low beat with no click. Mono."""
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    f_end, f_start, tau = (55.0, 105.0, 0.03) if soft else (55.0, 135.0, 0.024)
    phase = (
        2.0 * np.pi * (f_end * t + (f_start - f_end) * tau * (1.0 - np.exp(-t / tau)))
    )
    body = np.sin(phase) * np.exp(-t / (0.13 if soft else 0.105))
    # Quiet harmonics above, so the beat is still heard on small speakers.
    body += (0.4 if soft else 0.45) * np.sin(2.0 * phase) * np.exp(-t / 0.07)
    body += (0.16 if soft else 0.22) * np.sin(3.0 * phase) * np.exp(-t / 0.045)
    if not soft:
        r = rng(600)
        m = int(0.02 * SR)
        knock = lowpass(r.standard_normal(m), 1800.0, 2)
        knock *= np.exp(-np.arange(m) / (0.003 * SR))
        body[:m] += 0.18 * knock / float(np.max(np.abs(knock)))
    body = fade_in(body, int((0.004 if soft else 0.0012) * SR))
    body = fade_out(body, int(0.05 * SR))
    return body / float(np.max(np.abs(body))) * vel


def _skin_layer(
    n: int, f0: float, amps: np.ndarray, t60: np.ndarray, r: np.random.Generator
) -> np.ndarray:
    """The modes of a round skin, each with a phase of its own, from a soft stroke.

    A soft beater stays on the skin for a few milliseconds, so the layer
    takes 3 ms to start. The phases keep the modes from piling up in the
    first instant.
    """
    t = np.arange(n) / SR
    out = np.zeros(n)
    for ratio, a, ring in zip(_SKIN, amps, t60, strict=True):
        m = min(n, int(1.6 * ring * SR) + 1)
        phase = r.uniform(0.0, 2.0 * np.pi)
        out[:m] += (
            a
            * np.exp(-6.91 / ring * t[:m])
            * np.sin(2.0 * np.pi * f0 * ratio * t[:m] + phase)
        )
    k = int(0.003 * SR)
    out[:k] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    return out


# Which stroke each size of low hit uses: the seed of the phases of its upper
# skins. Of 24 strokes tried for each size, this is the one whose layers pile
# up least at the first instant, so the hit is loudest for its peak.
_HIT_STROKE = {1: 20, 2: 16, 3: 21}


@lru_cache(maxsize=64)
def low_hit(size: int = 2, vel: float = 1.0) -> np.ndarray:
    """A deep, short hit, in three sizes (1 small, 2 medium, 3 large). Mono.

    Three skins struck together, as a group of drums is: a large one with a
    low sweep under it, one an octave higher and one two octaves higher. The
    upper two die away within a tenth of a second and leave the deep tail
    alone. They are what a laptop or a phone speaker plays of the hit: on
    those, the large skin alone is almost silent.
    """
    dur = {1: 0.9, 2: 1.4, 3: 2.2}[size]
    ring = {1: 0.16, 2: 0.26, 3: 0.42}[size]
    f_end = {1: 58.0, 2: 49.0, 3: 41.0}[size]
    f_start = {1: 135.0, 2: 125.0, 3: 110.0}[size]
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = rng(700 + size)
    tau = 0.03
    phase = (
        2.0 * np.pi * (f_end * t + (f_start - f_end) * tau * (1.0 - np.exp(-t / tau)))
    )
    body = np.sin(phase) * np.exp(-t / ring)
    body += 0.35 * np.sin(2.0 * phase + 0.4) * np.exp(-t / (ring * 0.55))
    body += 0.16 * np.sin(3.0 * phase + 0.9) * np.exp(-t / (ring * 0.35))
    body = softclip(body * 1.6, 1.0) / 1.6
    # The large skin above the sub.
    skin_f = {1: 82.0, 2: 73.4, 3: 65.4}[size]
    skin_amps = np.array([1.0, 0.5, 0.25, 0.6, 0.2, 0.15, 0.1, 0.08, 0.2, 0.06])
    skin_t60 = np.array([0.5, 0.36, 0.3, 0.34, 0.24, 0.2, 0.18, 0.15, 0.2, 0.12])
    skin_t60 = skin_t60 * {1: 0.7, 2: 1.0, 3: 1.4}[size]
    warp = t + 0.1 * 0.03 * (1.0 - np.exp(-t / 0.03))
    drum = _decaying_partials(n, skin_f * _SKIN, skin_amps, 6.91 / skin_t60, warp)
    body = body / float(np.max(np.abs(body)))
    body += 0.7 * drum / float(np.max(np.abs(drum)))
    m = int(0.12 * SR)
    thud = lowpass(r.standard_normal(m), 320.0, 2) * np.exp(-np.arange(m) / (0.02 * SR))
    body = body / float(np.max(np.abs(body)))
    body[:m] += 0.25 * thud / float(np.max(np.abs(thud)))
    # The two smaller skins, an octave and two octaves above the large one,
    # and the knock of the stroke itself.
    r = rng(760 + size + 1000 * _HIT_STROKE[size])
    upper_amps = np.array([1.0, 0.55, 0.3, 0.6, 0.25, 0.2, 0.14, 0.12, 0.22, 0.1])
    for octave, length in ((2.0, 0.8), (4.0, 0.7)):
        layer = _skin_layer(n, octave * skin_f, upper_amps, skin_t60 * length, r)
        body += 0.7 * layer / float(np.max(np.abs(layer)))
    m = int(0.25 * SR)
    knock = bandpass(r.standard_normal(m), 400.0, 2500.0, 2)
    knock *= np.exp(-np.arange(m) / (0.025 * SR))
    k = int(0.002 * SR)
    knock[:k] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    body[:m] += 0.35 * knock / float(np.max(np.abs(knock)))
    body = highpass(body, 28.0, 2)
    # The top of the first stroke is rounded, as a skin itself gives way.
    body = soft_knee(body / float(np.max(np.abs(body))), 0.75, 0.5)
    body = fade_in(body, int(0.0008 * SR))
    body = fade_out(body, int(0.08 * SR))
    return body / float(np.max(np.abs(body))) * vel


@lru_cache(maxsize=64)
def click(var: int = 0, vel: float = 0.8) -> np.ndarray:
    """A dry tick, like a clock or a needle. Two voices: 0 is tick, 1 is tock."""
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    r = rng(800 + var)
    f = 2150.0 if var % 2 == 0 else 1620.0
    out = np.sin(2.0 * np.pi * f * t) * np.exp(-t / 0.003)
    out += 0.4 * np.sin(2.0 * np.pi * f * 2.76 * t) * np.exp(-t / 0.0016)
    hiss = highpass(r.standard_normal(n), 3000.0, 2) * np.exp(-t / 0.0012)
    out += 0.35 * hiss / float(np.max(np.abs(hiss)))
    out = fade_in(out, int(0.0002 * SR))
    return fade_out(out / float(np.max(np.abs(out))), int(0.01 * SR)) * vel


def _table(amps: np.ndarray, r: np.random.Generator) -> np.ndarray:
    """One cycle of a wave with the given harmonic levels and random phases."""
    spec = np.zeros(TABLE // 2 + 1, dtype=complex)
    phases = r.uniform(0.0, 2.0 * np.pi, len(amps))
    spec[1 : len(amps) + 1] = amps * np.exp(1j * phases) * (TABLE / 2.0)
    return np.fft.irfft(spec, TABLE)


def _read(
    table: np.ndarray, freq: np.ndarray | float, n: int, start: float
) -> np.ndarray:
    """Play a wavetable at a fixed or moving frequency."""
    if np.isscalar(freq):
        phase = start + float(freq) * np.arange(n) / SR
    else:
        phase = start + np.cumsum(freq) / SR
    idx = (phase - np.floor(phase)) * TABLE
    i0 = idx.astype(np.int64) % TABLE
    frac = idx - np.floor(idx)
    i1 = (i0 + 1) % TABLE
    return table[i0] * (1.0 - frac) + table[i1] * frac


def _string_spectrum(f0: float, bright: float) -> np.ndarray:
    count = max(1, int(min(12_000.0, 0.45 * SR) / (f0 * 1.03)))
    k = np.arange(1, count + 1)
    f = f0 * k
    corner = 1200.0 + 3000.0 * bright
    a = 1.0 / k
    a = a / np.sqrt(1.0 + (f / corner) ** 2)
    a = a / np.sqrt(1.0 + (f / 8000.0) ** 4)
    a = a * (1.0 + 0.5 * _gauss(np.log2(f / 480.0), 0.5))
    a = a * (1.0 + 0.3 * bright * _gauss(np.log2(f / 2700.0), 0.35))
    return a


def _envelope(n_hold: int, attack: float, release: float) -> np.ndarray:
    n_a = max(1, int(attack * SR))
    n_r = max(1, int(release * SR))
    n = n_hold + n_r
    env = np.ones(n)
    n_a = min(n_a, n_hold)
    env[:n_a] = 0.5 - 0.5 * np.cos(np.pi * np.arange(n_a) / n_a)
    env[n_hold:] = 0.5 + 0.5 * np.cos(np.pi * (np.arange(n_r) + 1) / n_r)
    return env


@lru_cache(maxsize=2048)
def strings(
    midi: float,
    dur: float,
    vel: float = 0.7,
    bright: float = 0.4,
    attack: float = 0.25,
    release: float = 0.7,
    voices: int = 6,
    width: float = 0.7,
    centre: float = 0.0,
    vibrato: float = 1.0,
    seed: int = 0,
) -> np.ndarray:
    """A small group of bowed strings playing one note. Stereo.

    Each player is a little out of tune with the others, starts at another
    point of the wave, sits at another place between the speakers and has a
    vibrato of their own that begins after the note has started.
    """
    f0 = mtof(midi)
    n_hold = int(dur * SR)
    env = _envelope(n_hold, attack, release)
    n = len(env)
    t = np.arange(n) / SR
    r = rng(900 + seed + int(midi * 13))
    amps = _string_spectrum(f0, bright)
    out = np.zeros((n, 2))
    for v in range(voices):
        cents = r.normal(0.0, 5.5)
        rate = r.uniform(5.0, 6.1)
        depth = r.uniform(4.0, 8.0) * vibrato
        onset = np.clip((t - r.uniform(0.2, 0.4)) / 0.5, 0.0, 1.0)
        wobble = depth * onset * np.sin(2.0 * np.pi * rate * t + r.uniform(0, 6.28))
        drift = 2.0 * np.sin(2.0 * np.pi * r.uniform(0.1, 0.3) * t + r.uniform(0, 6.28))
        freq = f0 * 2.0 ** ((cents + wobble + drift) / 1200.0)
        voice = _read(_table(amps, r), freq, n, r.uniform(0.0, 1.0))
        swell = 1.0 + 0.12 * np.sin(
            2.0 * np.pi * r.uniform(0.2, 0.6) * t + r.uniform(0, 6)
        )
        where = centre + width * (2.0 * (v + 0.5) / voices - 1.0)
        out += pan(voice * swell, where)
    out = out / np.sqrt(voices)
    out = (out.T * env).T
    return out * 0.5 * vel


@lru_cache(maxsize=1024)
def pad(
    midi: float,
    dur: float,
    vel: float = 0.6,
    corner: float = 320.0,
    attack: float = 1.4,
    release: float = 2.0,
    seed: int = 0,
) -> np.ndarray:
    """A dark, slow, held note with almost nothing above its corner. Stereo."""
    f0 = mtof(midi)
    n_hold = int(dur * SR)
    env = _envelope(n_hold, attack, release)
    n = len(env)
    t = np.arange(n) / SR
    r = rng(1100 + seed + int(midi * 17))
    count = max(1, int(min(6000.0, 0.45 * SR) / (f0 * 1.02)))
    k = np.arange(1, count + 1)
    amps = 1.0 / k / (1.0 + (f0 * k / corner) ** 2) ** 1.5
    out = np.zeros((n, 2))
    voices = 5
    for v in range(voices):
        cents = (v - 2) * 4.5 + r.normal(0.0, 1.0)
        drift = 3.0 * np.sin(
            2.0 * np.pi * r.uniform(0.05, 0.16) * t + r.uniform(0, 6.28)
        )
        freq = f0 * 2.0 ** ((cents + drift) / 1200.0)
        voice = _read(_table(amps, r), freq, n, r.uniform(0.0, 1.0))
        swell = 1.0 + 0.2 * np.sin(
            2.0 * np.pi * r.uniform(0.08, 0.2) * t + r.uniform(0, 6)
        )
        out += pan(voice * swell, 0.8 * (2.0 * (v + 0.5) / voices - 1.0))
    out = out / np.sqrt(voices)
    out = (out.T * env).T
    return out * 0.6 * vel


@lru_cache(maxsize=64)
def air(
    dur: float,
    vel: float = 0.5,
    attack: float = 2.0,
    release: float = 3.0,
    seed: int = 0,
):
    """A high, soft sheen of noise, well above the range of speech. Stereo."""
    n_hold = int(dur * SR)
    env = _envelope(n_hold, attack, release)
    n = len(env)
    t = np.arange(n) / SR
    r = rng(1300 + seed)
    out = np.zeros((n, 2))
    for ch in range(2):
        x = bandpass(r.standard_normal(n), 5200.0, 9500.0, 2)
        slow = 1.0 + 0.35 * np.sin(
            2.0 * np.pi * r.uniform(0.07, 0.19) * t + r.uniform(0, 6)
        )
        out[:, ch] = x * slow
    out = (out.T * env).T
    return out / 3.0 * vel


@lru_cache(maxsize=1024)
def bass(
    midi: float,
    dur: float,
    vel: float = 0.8,
    attack: float = 0.012,
    release: float = 0.09,
    drive: float = 1.5,
) -> np.ndarray:
    """A round low note with enough upper harmonics for small speakers. Mono."""
    f0 = mtof(midi)
    n_hold = int(dur * SR)
    env = _envelope(n_hold, attack, release)
    n = len(env)
    t = np.arange(n) / SR
    x = np.sin(2.0 * np.pi * f0 * t)
    x += 0.35 * np.sin(2.0 * np.pi * 2.0 * f0 * t + 0.3)
    x += 0.12 * np.sin(2.0 * np.pi * 3.0 * f0 * t + 0.7)
    x = np.tanh(x * drive) / np.tanh(drive)
    x = lowpass(x, 620.0, 2)
    return x * env * 0.7 * vel


def riser(dur: float, seed: int = 0, tone: float | None = 62.0) -> np.ndarray:
    """A gentle rise of air (and, if `tone` is set, a string group sliding up).

    The sound grows to its last sample and stops there, so it is placed to end
    exactly on the hit it leads to. Stereo.
    """
    n = round(dur * SR)
    t = np.arange(n) / SR
    x = t / dur
    centre = 500.0 * (9000.0 / 500.0) ** (x**1.3)
    out = np.zeros((n, 2))
    for ch in range(2):
        out[:, ch] = swept_noise(centre, 900.0, 1500 + seed * 2 + ch)
        out[:, ch] += 0.5 * swept_noise(centre * 0.5, 300.0, 1600 + seed * 2 + ch)
    out = out / float(np.max(np.abs(out)))
    if tone is not None:
        r = rng(1700 + seed)
        f0 = mtof(tone)
        amps = _string_spectrum(f0, 0.5)
        group = np.zeros((n, 2))
        for v in range(6):
            cents = -1200.0 * (1.0 - x) ** 2 * 0.25 + r.normal(0.0, 7.0)
            freq = f0 * 2.0 ** (cents / 1200.0)
            voice = _read(_table(amps, r), freq, n, r.uniform(0.0, 1.0))
            group += pan(voice, 0.8 * (2.0 * (v + 0.5) / 6 - 1.0)) * 0.22
        # Six voices this close in pitch beat slowly against each other. Hold
        # the group at an even level, so the rise is set by the envelope alone
        # and is at its loudest when it lands.
        box = np.ones(int(0.08 * SR))
        power = np.convolve((group**2).sum(axis=1), box, "same")
        power = power / np.convolve(np.ones(n), box, "same")
        level = np.sqrt(np.maximum(power, 0.02 * float(power.max())))
        out += (group.T * (float(level.mean()) / level)).T
    # A faint floor from the first sample, so there is no dead air at the head.
    env = 0.004 + 0.996 * x**2.4
    out = (out.T * env).T
    # The first few milliseconds fade in. The end stays open: the sound is at
    # its loudest there, and only the last millisecond and a half is rounded
    # off so that it does not stop on a jump.
    out = fade_in(out, int(0.002 * SR))
    out = fade_out(out, int(0.0015 * SR))
    return out / float(np.max(np.abs(out)))
