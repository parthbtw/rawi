"""Audio decoding and resampling for training clips."""

from __future__ import annotations

import io
from math import gcd

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

from rawi_train.config import SAMPLE_RATE


def to_mono_16k(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    """Return float32 mono audio at 16 kHz."""
    audio = np.asarray(samples, dtype=np.float32)
    if audio.ndim == 2:
        audio = audio.mean(axis=1)
    if sample_rate != SAMPLE_RATE:
        divisor = gcd(sample_rate, SAMPLE_RATE)
        audio = resample_poly(audio, SAMPLE_RATE // divisor, sample_rate // divisor)
    return np.ascontiguousarray(audio, dtype=np.float32)


def decode_audio(data: bytes) -> np.ndarray:
    """Decode an audio file held in memory to float32 mono at 16 kHz."""
    samples, sample_rate = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    return to_mono_16k(samples, sample_rate)


def seconds(audio: np.ndarray) -> float:
    return len(audio) / SAMPLE_RATE
