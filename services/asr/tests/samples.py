"""Builds small silent audio clips in memory for the tests.

Audio files never go into git, so every clip is made on the fly.
"""

from __future__ import annotations

import io
import wave
from fractions import Fraction

import av


def wav_clip(seconds: float, sample_rate: int = 8000) -> bytes:
    """A silent mono 16 bit WAV clip of exactly `seconds`."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(sample_rate)
        writer.writeframes(b"\x00\x00" * round(seconds * sample_rate))
    return buffer.getvalue()


def encoded_clip(
    container_format: str, codec: str, seconds: float, sample_rate: int
) -> bytes:
    """A silent mono clip in a compressed format, such as Opus in WebM."""
    frame_samples = 960
    buffer = io.BytesIO()
    with av.open(buffer, "w", format=container_format) as container:
        stream = container.add_stream(codec, rate=sample_rate)
        stream.layout = "mono"
        written = 0
        while written < seconds * sample_rate:
            frame = av.AudioFrame(
                format=stream.codec_context.format.name,
                layout="mono",
                samples=frame_samples,
            )
            for plane in frame.planes:
                plane.update(bytes(plane.buffer_size))
            frame.sample_rate = sample_rate
            frame.pts = written
            frame.time_base = Fraction(1, sample_rate)
            container.mux(stream.encode(frame))
            written += frame_samples
        container.mux(stream.encode(None))
    return buffer.getvalue()


def pcm_silence(seconds: float) -> bytes:
    """Raw 16 kHz mono 16 bit PCM, the format /stream takes."""
    return b"\x00\x00" * round(seconds * 16000)
