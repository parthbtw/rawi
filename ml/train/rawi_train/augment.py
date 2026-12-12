"""Optional noise for training clips, to sound more like a festival.

A festival recording has a crowd, wind, a public address system and a phone
held at arm's length. With the switch on, about half of the training clips
get one or more of: crowd babble mixed from other training clips, coloured
noise, a short echo and a change of level. Dev clips are never changed.

The change made to a clip depends only on the seed, the epoch and the clip's
position, so a resumed run hears exactly what an unbroken run would.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from rawi_train.config import SAMPLE_RATE
from rawi_train.data import Clip

PROBABILITY = 0.5


def _power(audio: np.ndarray) -> float:
    return float(np.mean(np.square(audio))) + 1e-10


def _mix(audio: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    """Add `noise` to `audio` so that speech is `snr_db` decibels above it."""
    scale = np.sqrt(_power(audio) / (_power(noise) * 10 ** (snr_db / 10)))
    return audio + scale * noise


def _coloured_noise(rng: np.random.Generator, length: int) -> np.ndarray:
    """White, pink or brown noise: hiss, wind and rumble."""
    spectrum = np.fft.rfft(rng.standard_normal(length))
    frequencies = np.arange(len(spectrum), dtype=np.float64)
    frequencies[0] = 1.0
    exponent = rng.choice([0.0, 0.5, 1.0])
    return np.fft.irfft(spectrum / frequencies**exponent, n=length)


def _babble(rng: np.random.Generator, clips: Sequence[Clip], length: int) -> np.ndarray:
    """A crowd: several other training clips talking over each other."""
    crowd = np.zeros(length, dtype=np.float64)
    for _ in range(int(rng.integers(3, 7))):
        voice = clips[int(rng.integers(len(clips)))].audio
        if len(voice) == 0:
            continue
        start = int(rng.integers(len(voice)))
        repeats = -(-(start + length) // len(voice))
        crowd += np.tile(voice, repeats)[start : start + length]
    return crowd


def _echo(rng: np.random.Generator, audio: np.ndarray) -> np.ndarray:
    """A short room or tent echo made from decaying noise."""
    seconds = rng.uniform(0.15, 0.6)
    length = int(seconds * SAMPLE_RATE)
    decay = np.exp(-6.9 * np.arange(length) / length)
    impulse = rng.standard_normal(length) * decay
    impulse[0] = 1.0
    impulse[1:] *= rng.uniform(0.05, 0.3) / np.sqrt(_power(impulse[1:]) * length)
    wet = np.convolve(audio, impulse)[: len(audio)]
    return wet * np.sqrt(_power(audio) / _power(wet))


def augment(clip: Clip, clips: Sequence[Clip], rng: np.random.Generator) -> Clip:
    """Return `clip` with festival noise, or unchanged about half the time."""
    if rng.random() >= PROBABILITY or len(clip.audio) == 0:
        return clip
    audio = clip.audio.astype(np.float64)
    if rng.random() < 0.3:
        audio = _echo(rng, audio)
    kind = rng.choice(["babble", "noise", "both"])
    if kind in ("babble", "both"):
        audio = _mix(audio, _babble(rng, clips, len(audio)), rng.uniform(8, 20))
    if kind in ("noise", "both"):
        audio = _mix(audio, _coloured_noise(rng, len(audio)), rng.uniform(8, 25))
    audio = audio * 10 ** (rng.uniform(-6, 3) / 20)
    peak = float(np.max(np.abs(audio)))
    if peak > 0.99:
        audio = audio * (0.99 / peak)
    return Clip(clip.id, clip.source, audio.astype(np.float32), clip.text)


class NoisyClips(Sequence[Clip]):
    """The training clips of one epoch with the noise switch on."""

    def __init__(self, clips: Sequence[Clip], seed: int, epoch: int) -> None:
        self.clips = clips
        self.seed = seed
        self.epoch = epoch

    def __len__(self) -> int:
        return len(self.clips)

    def __getitem__(self, index: int) -> Clip:  # type: ignore[override]
        rng = np.random.default_rng([self.seed, self.epoch, index])
        return augment(self.clips[index], self.clips, rng)
