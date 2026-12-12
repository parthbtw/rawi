"""Decodes an uploaded clip into the samples the speech model takes.

Decoding uses PyAV, which carries its own FFmpeg, so the service needs no
system packages for the accepted types (WAV, WebM, Ogg, MP3, MP4, FLAC).
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from fractions import Fraction

import av
import av.error
import numpy as np

from rawi_asr.config import ENGINE_SAMPLE_RATE, MAX_CLIP_SECONDS
from rawi_asr.errors import ErrorCode, ServiceError


@dataclass(frozen=True)
class DecodedAudio:
    """One clip, ready for an engine."""

    # Mono float32 samples between -1 and 1, at ENGINE_SAMPLE_RATE.
    samples: np.ndarray
    # Length of the clip as it was uploaded, in seconds.
    duration: float


def decode_audio(data: bytes, max_seconds: float = MAX_CLIP_SECONDS) -> DecodedAudio:
    """Decode a clip to mono 16 kHz samples and measure its length.

    The length is counted from decoded samples, because a recording made in
    the browser often has no length in its header. Decoding stops as soon as
    the clip passes `max_seconds`, so an over long file costs little.

    Raises ServiceError with `unsupported_audio` when the bytes are not audio
    that can be decoded, and with `audio_too_long` when the clip is longer
    than `max_seconds`.
    """
    # Counted as an exact fraction. Adding thousands of float frame lengths
    # drifts by a hair, which would reject a clip of exactly `max_seconds`.
    seconds = Fraction(0)
    # The resampler keeps the channels apart. They are averaged below,
    # because FFmpeg's own mix to mono makes two equal channels louder.
    resampler = av.AudioResampler(format="fltp", rate=ENGINE_SAMPLE_RATE)
    pieces: list[np.ndarray] = []
    try:
        with av.open(io.BytesIO(data), mode="r") as container:
            if not container.streams.audio:
                raise _undecodable()
            for frame in container.decode(container.streams.audio[0]):
                if frame.sample_rate:
                    seconds += Fraction(frame.samples, frame.sample_rate)
                if seconds > max_seconds:
                    raise ServiceError(
                        ErrorCode.AUDIO_TOO_LONG,
                        f"The clip is longer than {max_seconds:g} seconds.",
                    )
                pieces.extend(_arrays(resampler.resample(frame)))
            # Passing None drains the samples the resampler still holds.
            pieces.extend(_arrays(resampler.resample(None)))
    except (av.error.FFmpegError, ValueError, IndexError) as error:
        raise _undecodable() from error
    if seconds <= 0:
        raise _undecodable()
    samples = (
        np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)
    ).astype(np.float32, copy=False)
    return DecodedAudio(samples=samples, duration=float(seconds))


def _arrays(frames: list[av.AudioFrame]) -> list[np.ndarray]:
    """Each frame as one row of samples, the mean of its channels."""
    return [frame.to_ndarray().mean(axis=0, dtype=np.float32) for frame in frames]


def _undecodable() -> ServiceError:
    return ServiceError(ErrorCode.UNSUPPORTED_AUDIO, "The audio could not be decoded.")
