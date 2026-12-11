"""Decoding an upload into the samples an engine takes."""

from __future__ import annotations

import io
import wave

import numpy as np
import pytest
from samples import encoded_clip, tone, wav_clip, wav_of

from rawi_asr.audio import decode_audio
from rawi_asr.errors import ErrorCode, ServiceError


def test_samples_are_mono_float32_at_16_khz():
    audio = decode_audio(wav_of(tone(2.0)))
    assert audio.samples.dtype == np.float32
    assert audio.samples.ndim == 1
    assert len(audio.samples) == 32000
    assert audio.duration == 2.0


def test_the_sound_survives_decoding():
    original = tone(1.0, level=0.5)
    decoded = decode_audio(wav_of(original)).samples
    assert np.max(np.abs(decoded - original)) < 0.001


def test_other_sample_rates_are_resampled():
    audio = decode_audio(wav_of(tone(1.5, sample_rate=44100), sample_rate=44100))
    assert audio.duration == pytest.approx(1.5, abs=0.001)
    assert len(audio.samples) == pytest.approx(1.5 * 16000, abs=200)
    # Still a 220 Hz tone at the same loudness: nothing was stretched.
    middle = audio.samples[4000:20000]
    assert np.sqrt(np.mean(middle**2)) == pytest.approx(0.3 / np.sqrt(2), rel=0.05)
    crossings = np.sum(np.diff(np.signbit(middle).astype(np.int8)) != 0)
    assert crossings == pytest.approx(2 * 220, abs=4)


def test_stereo_is_mixed_down_to_one_channel():
    left = (tone(1.0, level=0.4) * 32767).astype("<i2")
    stereo = np.stack([left, left], axis=1)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as writer:
        writer.setnchannels(2)
        writer.setsampwidth(2)
        writer.setframerate(16000)
        writer.writeframes(stereo.tobytes())

    audio = decode_audio(buffer.getvalue())
    assert audio.samples.ndim == 1
    assert len(audio.samples) == 16000
    assert audio.duration == 1.0
    assert np.max(np.abs(audio.samples)) == pytest.approx(0.4, rel=0.1)


@pytest.mark.parametrize(
    ("container_format", "codec", "sample_rate"),
    [("webm", "libopus", 48000), ("ogg", "libopus", 48000), ("flac", "flac", 16000)],
)
def test_compressed_clips_give_samples_for_their_whole_length(
    container_format, codec, sample_rate
):
    audio = decode_audio(encoded_clip(container_format, codec, 3.0, sample_rate))
    assert audio.duration == pytest.approx(3.0, abs=0.1)
    assert len(audio.samples) == pytest.approx(audio.duration * 16000, rel=0.02)


def test_a_silent_clip_decodes_to_zeros():
    audio = decode_audio(wav_clip(1.0))
    assert audio.duration == 1.0
    assert not audio.samples.any()


def test_a_clip_past_the_limit_is_too_long():
    with pytest.raises(ServiceError) as caught:
        decode_audio(wav_clip(2.0), max_seconds=1.5)
    assert caught.value.code is ErrorCode.AUDIO_TOO_LONG


def test_bytes_that_are_not_audio_are_unsupported():
    with pytest.raises(ServiceError) as caught:
        decode_audio(b"this is not audio at all")
    assert caught.value.code is ErrorCode.UNSUPPORTED_AUDIO
