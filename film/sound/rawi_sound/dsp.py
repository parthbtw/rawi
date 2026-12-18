"""Small signal helpers shared by the music and the designed sounds.

Everything here is causal: a filter never rings before the sound it filters,
so an event that starts on the grid stays on the grid.
"""

from __future__ import annotations

import numpy as np
from scipy import signal

from .grid import SR


def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


def db_to_lin(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def lin_to_db(x: float | np.ndarray) -> float | np.ndarray:
    return 20.0 * np.log10(np.maximum(np.abs(x), 1e-12))


def mtof(midi: float) -> float:
    """Frequency in Hz of a MIDI note number, A4 (69) at 440 Hz."""
    return float(440.0 * 2.0 ** ((midi - 69.0) / 12.0))


def lowpass(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, hz, btype="low", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def highpass(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, hz, btype="high", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def bandpass(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, [lo, hi], btype="band", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def peaking(x: np.ndarray, hz: float, gain_db: float, q: float = 1.0) -> np.ndarray:
    """One peaking equaliser band (the usual audio cookbook biquad)."""
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * hz / SR
    alpha = np.sin(w0) / (2.0 * q)
    b = np.array([1.0 + alpha * a, -2.0 * np.cos(w0), 1.0 - alpha * a])
    den = np.array([1.0 + alpha / a, -2.0 * np.cos(w0), 1.0 - alpha / a])
    return signal.lfilter(b / den[0], den / den[0], x, axis=0)


def shelf(x: np.ndarray, hz: float, gain_db: float, high: bool = False) -> np.ndarray:
    """A first order low or high shelf."""
    g = 10.0 ** (gain_db / 20.0)
    k = np.tan(np.pi * hz / SR)
    if high:
        if g >= 1.0:
            b = np.array([g + k, k - g])
            a = np.array([1.0 + k, k - 1.0])
        else:
            b = np.array([1.0 + k, k - 1.0])
            a = np.array([1.0 / g + k, k - 1.0 / g])
    elif g >= 1.0:
        b = np.array([1.0 + g * k, g * k - 1.0])
        a = np.array([1.0 + k, k - 1.0])
    else:
        b = np.array([1.0 + k, k - 1.0])
        a = np.array([1.0 + k / g, k / g - 1.0])
    return signal.lfilter(b / a[0], a / a[0], x, axis=0)


def fade_in(x: np.ndarray, n: int) -> np.ndarray:
    """Raised cosine fade in over the first n samples. Returns a copy."""
    y = np.array(x, dtype=np.float64, copy=True)
    n = int(min(n, len(y)))
    if n > 0:
        ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
        y[:n] = (y[:n].T * ramp).T
    return y


def fade_out(x: np.ndarray, n: int) -> np.ndarray:
    """Raised cosine fade out over the last n samples. Returns a copy."""
    y = np.array(x, dtype=np.float64, copy=True)
    n = int(min(n, len(y)))
    if n > 0:
        ramp = 0.5 + 0.5 * np.cos(np.pi * (np.arange(n) + 1) / n)
        y[-n:] = (y[-n:].T * ramp).T
    return y


def softclip(x: np.ndarray, drive: float = 1.0) -> np.ndarray:
    """A tanh curve that leaves small signals alone and rounds off the peaks."""
    return np.tanh(x * drive) / drive


def soft_knee(x: np.ndarray, ceiling: float, knee: float = 0.5) -> np.ndarray:
    """Bend what rises above `knee` times the ceiling; leave the rest alone.

    Below the knee the signal passes untouched. Above it the curve bends
    smoothly and never passes the ceiling.
    """
    start = knee * ceiling
    room = ceiling - start
    size = np.abs(x)
    bent = start + room * np.tanh(np.maximum(size - start, 0.0) / room)
    return np.where(size > start, np.sign(x) * bent, x)


def pan(mono: np.ndarray, position: float = 0.0) -> np.ndarray:
    """Constant power pan. Position runs from -1 (left) to 1 (right)."""
    angle = (float(np.clip(position, -1.0, 1.0)) + 1.0) * np.pi / 4.0
    return np.stack([mono * np.cos(angle), mono * np.sin(angle)], axis=1)


def normalise(x: np.ndarray, peak: float = 1.0) -> np.ndarray:
    top = float(np.max(np.abs(x)))
    if top <= 0.0:
        return x
    return x * (peak / top)


def swept_noise(freq: np.ndarray, half_band: float, seed: int) -> np.ndarray:
    """Band limited noise whose centre follows `freq` (Hz, one value a sample).

    White noise is low passed to `half_band`, then shifted up to the moving
    centre, so the band never smears and nothing loops over samples.
    """
    n = len(freq)
    r = rng(seed)
    sos = signal.butter(2, half_band, btype="low", fs=SR, output="sos")
    re = signal.sosfilt(sos, r.standard_normal(n))
    im = signal.sosfilt(sos, r.standard_normal(n))
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    return re * np.cos(phase) - im * np.sin(phase)


def reverb_ir(
    t60: float = 2.2,
    seed: int = 11,
    predelay: float = 0.018,
    damping: float = 0.35,
) -> np.ndarray:
    """A stereo room made of shaped noise.

    Four bands of noise decay at their own speed (the top fastest, like air in
    a real room), the two channels are independent so the tail is wide, and a
    few early echoes come first. Returns an array of shape (n, 2) whose
    channels each carry unit energy.
    """
    n = int((t60 * 1.25) * SR)
    t = np.arange(n) / SR
    r = rng(seed)
    bands = [
        (None, 250.0, t60 * 0.85),
        (250.0, 1500.0, t60),
        (1500.0, 5000.0, t60 * (1.0 - 0.55 * damping)),
        (5000.0, None, t60 * (1.0 - 1.2 * damping)),
    ]
    out = np.zeros((n, 2))
    for ch in range(2):
        tail = np.zeros(n)
        for lo, hi, band_t60 in bands:
            noise = r.standard_normal(n)
            if lo is None:
                noise = lowpass(noise, hi, 2)
            elif hi is None:
                noise = highpass(noise, lo, 2)
            else:
                noise = bandpass(noise, lo, hi, 2)
            tail += noise * np.exp(-6.91 * t / max(band_t60, 0.05))
        build = int(0.03 * SR)
        tail[:build] *= np.linspace(0.0, 1.0, build) ** 2
        early = np.zeros(n)
        for _ in range(7):
            when = int(r.uniform(0.004, 0.055) * SR)
            early[when] += r.uniform(0.25, 0.6) * r.choice([-1.0, 1.0])
        early = lowpass(early, 6000.0, 1)
        tail = tail / np.sqrt(np.sum(tail**2))
        early = early / np.sqrt(np.sum(early**2)) * 0.35
        out[:, ch] = tail + early
    pre = np.zeros((int(predelay * SR), 2))
    ir = np.concatenate([pre, out], axis=0)
    ir = highpass(ir, 160.0, 2)
    ir = lowpass(ir, 12_000.0, 1)
    return ir / np.sqrt(np.sum(ir**2, axis=0))


def convolve(x: np.ndarray, ir: np.ndarray, keep_tail: bool = False) -> np.ndarray:
    """Convolve a stereo signal with a stereo impulse response."""
    n = len(x) + (len(ir) - 1 if keep_tail else 0)
    out = np.zeros((n, 2))
    for ch in range(2):
        wet = signal.oaconvolve(x[:, ch], ir[:, ch])
        out[:, ch] = wet[:n]
    return out


def ping_pong(x: np.ndarray, delay: int, feedback: float, taps: int = 5) -> np.ndarray:
    """Echoes that step from side to side, `delay` samples apart.

    Only the echoes are returned, not the direct sound. The first echo leans
    left, the next right, and so on. Each echo is a little darker.
    """
    mono = x.mean(axis=1) if x.ndim == 2 else x
    out = np.zeros((len(mono), 2))
    echo = mono
    for k in range(1, taps + 1):
        echo = lowpass(echo, 3200.0, 1) * feedback
        shift = k * delay
        if shift >= len(mono):
            break
        side = -0.55 if k % 2 else 0.55
        out[shift:] += pan(echo[: len(mono) - shift], side)
    return out


def limiter_gain(
    x: np.ndarray, ceiling_db: float = -2.6, window: float = 0.03
) -> np.ndarray:
    """A look ahead limiter as one gain curve for the whole mix.

    The curve never lets a sample above the ceiling, and it moves smoothly
    over `window` seconds on both sides of a peak. Because it is only a gain
    curve, it can be applied to every stem and the stems still add up.
    """
    from scipy.ndimage import minimum_filter1d, uniform_filter1d

    peak = np.abs(x).max(axis=1) if x.ndim == 2 else np.abs(x)
    need = np.minimum(1.0, db_to_lin(ceiling_db) / np.maximum(peak, 1e-9))
    size = int(window * SR) | 1
    gain = minimum_filter1d(need, size=size, mode="nearest")
    return uniform_filter1d(gain, size=size, mode="nearest")
