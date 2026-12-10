"""Reads an uploaded clip far enough to know it is real audio and how long.

Decoding uses PyAV, which carries its own FFmpeg, so the service needs no
system packages for the accepted types (WAV, WebM, Ogg, MP3, MP4, FLAC).
"""

from __future__ import annotations

import io
from fractions import Fraction

import av
import av.error

from rawi_asr.config import MAX_CLIP_SECONDS
from rawi_asr.errors import ErrorCode, ServiceError


def measure_duration(data: bytes, max_seconds: float = MAX_CLIP_SECONDS) -> float:
    """Return the length of the clip in seconds by decoding it.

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
    except (av.error.FFmpegError, ValueError, IndexError) as error:
        raise _undecodable() from error
    if seconds <= 0:
        raise _undecodable()
    return float(seconds)


def _undecodable() -> ServiceError:
    return ServiceError(ErrorCode.UNSUPPORTED_AUDIO, "The audio could not be decoded.")
