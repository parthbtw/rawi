"""Measurements that stand in for ears.

Nobody on this film can listen, so every claim about the sound is a number or
a picture from here: loudness (ITU-R BS.1770), true peak, how the energy is
spread over the spectrum, how alike the two channels are, where the onsets
fall against the beat grid, and where the file is truly silent.
"""

from __future__ import annotations

import numpy as np
from scipy import signal

from .grid import BEAT, SIXTEENTH, SR

# K weighting for 48 kHz, from ITU-R BS.1770-4: a high shelf, then a high pass.
_K_SHELF_B = np.array([1.53512485958697, -2.69169618940638, 1.19839281085285])
_K_SHELF_A = np.array([1.0, -1.69065929318241, 0.73248077421585])
_K_HIGH_B = np.array([1.0, -2.0, 1.0])
_K_HIGH_A = np.array([1.0, -1.99004745483398, 0.99007225036621])

BANDS: list[tuple[str, float, float]] = [
    ("under 30 Hz", 0.0, 30.0),
    ("30 to 60 Hz", 30.0, 60.0),
    ("60 to 150 Hz", 60.0, 150.0),
    ("150 to 300 Hz", 150.0, 300.0),
    ("300 Hz to 1 kHz", 300.0, 1000.0),
    ("1 to 2 kHz", 1000.0, 2000.0),
    ("2 to 5 kHz", 2000.0, 5000.0),
    ("5 to 10 kHz", 5000.0, 10_000.0),
    ("over 10 kHz", 10_000.0, 24_000.0),
]


def _stereo(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    return np.stack([x, x], axis=1) if x.ndim == 1 else x


def k_weight(x: np.ndarray) -> np.ndarray:
    y = signal.lfilter(_K_SHELF_B, _K_SHELF_A, x, axis=0)
    return signal.lfilter(_K_HIGH_B, _K_HIGH_A, y, axis=0)


def _block_power(x: np.ndarray, block: int, hop: int) -> np.ndarray:
    """Mean square of each block, summed over the channels."""
    y = k_weight(_stereo(x))
    sq = np.sum(y * y, axis=1)
    csum = np.concatenate([[0.0], np.cumsum(sq)])
    starts = np.arange(0, len(sq) - block + 1, hop)
    return (csum[starts + block] - csum[starts]) / block


def integrated_lufs(x: np.ndarray) -> float:
    """Programme loudness with the two gates of BS.1770-4."""
    block = int(0.4 * SR)
    power = _block_power(x, block, block // 4)
    if len(power) == 0:
        return -np.inf
    loud = -0.691 + 10.0 * np.log10(np.maximum(power, 1e-20))
    keep = power[loud > -70.0]
    if len(keep) == 0:
        return -np.inf
    relative = -0.691 + 10.0 * np.log10(np.mean(keep)) - 10.0
    keep = power[(loud > -70.0) & (loud > relative)]
    if len(keep) == 0:
        return -np.inf
    return float(-0.691 + 10.0 * np.log10(np.mean(keep)))


def short_term_lufs(x: np.ndarray, hop_s: float = 1.0) -> np.ndarray:
    """Loudness of each 3 second window, one value every `hop_s` seconds."""
    power = _block_power(x, 3 * SR, int(hop_s * SR))
    return -0.691 + 10.0 * np.log10(np.maximum(power, 1e-20))


def momentary_max_lufs(x: np.ndarray) -> float:
    power = _block_power(x, int(0.4 * SR), int(0.1 * SR))
    if len(power) == 0:
        return -np.inf
    return float(-0.691 + 10.0 * np.log10(max(float(power.max()), 1e-20)))


def loudness_of(x: np.ndarray) -> float:
    """Ungated loudness of a whole stretch, for comparing sections."""
    y = k_weight(_stereo(x))
    power = float(np.mean(np.sum(y * y, axis=1)))
    return float(-0.691 + 10.0 * np.log10(max(power, 1e-20)))


def true_peak_db(x: np.ndarray) -> float:
    """Highest level between the samples too, found at four times the rate."""
    x = _stereo(x)
    top = 0.0
    chunk = SR * 20
    for start in range(0, len(x), chunk):
        lo = max(0, start - 256)
        part = x[lo : start + chunk + 256]
        up = signal.resample_poly(part, 4, 1, axis=0)
        top = max(top, float(np.max(np.abs(up))))
    return float(20.0 * np.log10(max(top, 1e-12)))


def sample_peak_db(x: np.ndarray) -> float:
    return float(20.0 * np.log10(max(float(np.max(np.abs(x))), 1e-12)))


def band_levels(x: np.ndarray) -> dict[str, float]:
    """Share of the energy in each band, in dB relative to the whole."""
    mono = _stereo(x).mean(axis=1)
    if len(mono) < 4096 or not np.any(mono):
        return {name: -np.inf for name, _, _ in BANDS}
    freqs, power = signal.welch(mono, fs=SR, nperseg=8192, noverlap=4096)
    total = float(np.sum(power))
    out = {}
    for name, lo, hi in BANDS:
        part = float(np.sum(power[(freqs >= lo) & (freqs < hi)]))
        out[name] = float(10.0 * np.log10(max(part / total, 1e-12)))
    return out


def third_octaves(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Level in each third of an octave from 25 Hz to 20 kHz, in dBFS."""
    mono = _stereo(x).mean(axis=1)
    freqs, power = signal.welch(mono, fs=SR, nperseg=16384, noverlap=8192)
    df = freqs[1] - freqs[0]
    centres = 1000.0 * 2.0 ** (np.arange(-16, 14) / 3.0)
    levels = []
    for c in centres:
        lo, hi = c / 2 ** (1 / 6), c * 2 ** (1 / 6)
        part = float(np.sum(power[(freqs >= lo) & (freqs < hi)]) * df)
        levels.append(10.0 * np.log10(max(part, 1e-20)))
    return centres, np.array(levels)


def correlation(x: np.ndarray) -> float:
    """How alike left and right are: 1 is mono, 0 is unrelated, -1 cancels."""
    x = _stereo(x)
    left, right = x[:, 0], x[:, 1]
    den = float(np.sqrt(np.sum(left * left) * np.sum(right * right)))
    if den <= 0.0:
        return 1.0
    return float(np.sum(left * right) / den)


def side_to_mid_db(x: np.ndarray) -> float:
    """Level of the difference of the channels against their sum."""
    x = _stereo(x)
    mid = x[:, 0] + x[:, 1]
    side = x[:, 0] - x[:, 1]
    m, s = float(np.sum(mid * mid)), float(np.sum(side * side))
    if m <= 0.0:
        return -np.inf
    return float(10.0 * np.log10(max(s / m, 1e-12)))


def onsets(x: np.ndarray, floor_db: float = -45.0) -> np.ndarray:
    """Sample positions where the sound jumps up suddenly.

    The level is followed over 1 ms steps. A step counts as an onset when it is
    well above the level of the 10 ms before it and above the floor.
    """
    mono = np.abs(_stereo(x)).max(axis=1)
    hop = SR // 1000
    n = len(mono) // hop
    env = mono[: n * hop].reshape(n, hop).max(axis=1)
    db = 20.0 * np.log10(np.maximum(env, 1e-9))
    before = np.full(n, -180.0)
    for lag in range(1, 11):
        before[lag:] = np.maximum(before[lag:], db[:-lag])
    rise = db - before
    hits = np.flatnonzero((rise > 9.0) & (db > floor_db))
    if len(hits) == 0:
        return hits
    keep = [hits[0]]
    for h in hits[1:]:
        if h - keep[-1] > 40:
            keep.append(h)
    out = []
    for h in keep:
        lo = max(0, h * hop - hop)
        seg = mono[lo : h * hop + hop]
        thresh = 10.0 ** ((db[h] - 20.0) / 20.0)
        first = int(np.argmax(seg > thresh))
        out.append(lo + first)
    return np.array(out, dtype=np.int64)


def grid_error(positions: np.ndarray, unit: int = SIXTEENTH) -> np.ndarray:
    """Distance in samples from each position to the nearest grid line."""
    nearest = np.round(positions / unit) * unit
    return positions - nearest


def tempo_estimate(x: np.ndarray) -> float:
    """Beats a minute, from how the loudness curve repeats itself."""
    mono = np.abs(_stereo(x)).mean(axis=1)
    hop = 48
    n = len(mono) // hop
    env = mono[: n * hop].reshape(n, hop).mean(axis=1)
    flux = np.maximum(np.diff(env), 0.0)
    flux = flux - flux.mean()
    size = 1 << int(np.ceil(np.log2(2 * len(flux))))
    spec = np.fft.rfft(flux, size)
    ac = np.fft.irfft(spec * np.conj(spec))[: len(flux)]
    rate = SR / hop
    # Look for the repeat closest to one beat: between 100 and 150 a minute.
    lo, hi = int(rate * 60 / 150), int(rate * 60 / 100)
    lag = lo + int(np.argmax(ac[lo:hi]))
    y0, y1, y2 = ac[lag - 1], ac[lag], ac[lag + 1]
    shift = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0.0
    return float(60.0 * rate / (lag + shift))


def first_sound(x: np.ndarray, threshold_db: float = -60.0) -> int:
    """Index of the first sample above the threshold, or -1 if none."""
    mono = np.abs(_stereo(x)).max(axis=1)
    over = np.flatnonzero(mono > 10.0 ** (threshold_db / 20.0))
    return int(over[0]) if len(over) else -1


def is_digital_zero(x: np.ndarray) -> bool:
    return not bool(np.any(x))


def clicks(x: np.ndarray, limit: float = 0.25) -> int:
    """Count sample to sample jumps larger than `limit` of full scale."""
    x = _stereo(x)
    return int(np.sum(np.abs(np.diff(x, axis=0)) > limit))


def beats_in(seconds: float) -> float:
    return seconds * SR / BEAT


def spectrogram_png(
    x: np.ndarray,
    path: str,
    title: str,
    start_s: float = 0.0,
    bar_lines: bool = True,
    top_db: float = 0.0,
    span_db: float = 90.0,
) -> None:
    """Save a picture of the sound: level over time on top, spectrum below."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    x = _stereo(x)
    mono = x.mean(axis=1)
    nper = 4096 if len(mono) > SR else 1024
    f, t, s = signal.spectrogram(
        mono, fs=SR, nperseg=nper, noverlap=nper * 3 // 4, scaling="spectrum"
    )
    level = 10.0 * np.log10(np.maximum(s, 1e-14))
    fig, (ax0, ax1) = plt.subplots(
        2, 1, figsize=(13, 6.4), height_ratios=[1, 3], sharex=True
    )
    hop = max(1, len(mono) // 4000)
    m = len(mono) // hop
    peak = np.abs(x[: m * hop]).max(axis=1).reshape(m, hop).max(axis=1)
    tt = start_s + (np.arange(m) + 0.5) * hop / SR
    ax0.fill_between(
        tt, 20.0 * np.log10(np.maximum(peak, 1e-6)), -90.0, color="#0372C9"
    )
    ax0.set_ylim(-72.0, 0.0)
    ax0.set_ylabel("peak, dBFS")
    ax0.set_title(title, loc="left")
    ax0.grid(alpha=0.3)
    keep = f >= 20.0
    mesh = ax1.pcolormesh(
        start_s + t,
        f[keep],
        level[keep],
        vmin=top_db - span_db,
        vmax=top_db,
        cmap="magma",
        shading="auto",
    )
    ax1.set_yscale("log")
    ax1.set_ylim(20.0, 22_000.0)
    ax1.set_yticks([30, 60, 150, 300, 1000, 3000, 5000, 10_000, 20_000])
    ax1.set_yticklabels(["30", "60", "150", "300", "1k", "3k", "5k", "10k", "20k"])
    ax1.set_ylabel("Hz")
    ax1.set_xlabel("seconds")
    if bar_lines:
        first_bar = int(np.ceil(start_s / 2.0))
        last_bar = int(np.floor((start_s + len(mono) / SR) / 2.0))
        for b in range(first_bar, last_bar + 1):
            for ax in (ax0, ax1):
                ax.axvline(
                    b * 2.0, color="white" if ax is ax1 else "black", lw=0.4, alpha=0.5
                )
    fig.colorbar(mesh, ax=[ax0, ax1], label="dB", pad=0.01)
    fig.savefig(path, dpi=110, bbox_inches="tight")
    plt.close(fig)
