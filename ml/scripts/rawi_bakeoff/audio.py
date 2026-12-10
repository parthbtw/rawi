"""Audio helpers: every model hears the same 16 kHz mono signal."""

from __future__ import annotations

import io
from math import gcd

import numpy as np
import soundfile
from scipy.signal import resample_poly

TARGET_RATE = 16_000


def decode_audio(data: bytes) -> np.ndarray:
    """Decode an audio file held in memory to 16 kHz mono float32 samples."""
    samples, rate = soundfile.read(io.BytesIO(data), dtype="float32", always_2d=True)
    mono = samples.mean(axis=1)
    if rate != TARGET_RATE:
        divisor = gcd(int(rate), TARGET_RATE)
        mono = resample_poly(mono, TARGET_RATE // divisor, int(rate) // divisor)
    return np.ascontiguousarray(mono, dtype=np.float32)


def encode_wav(samples: np.ndarray) -> bytes:
    """Encode 16 kHz mono samples as a 16 bit WAV file, for the API baselines."""
    buffer = io.BytesIO()
    soundfile.write(buffer, samples, TARGET_RATE, format="WAV", subtype="PCM_16")
    return buffer.getvalue()


def duration_seconds(samples: np.ndarray) -> float:
    return len(samples) / TARGET_RATE
