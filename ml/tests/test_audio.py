import io

import numpy as np
import soundfile

from rawi_bakeoff.audio import TARGET_RATE, decode_audio, duration_seconds, encode_wav


def _tone(rate: int, seconds: float, channels: int) -> bytes:
    time = np.arange(int(rate * seconds)) / rate
    wave = 0.2 * np.sin(2 * np.pi * 440 * time)
    data = np.stack([wave] * channels, axis=1)
    buffer = io.BytesIO()
    soundfile.write(buffer, data, rate, format="WAV", subtype="PCM_16")
    return buffer.getvalue()


def test_stereo_44k_audio_becomes_16k_mono():
    # Both test sets ship 44.1 kHz stereo WAV files.
    samples = decode_audio(_tone(44_100, 1.0, channels=2))
    assert samples.dtype == np.float32
    assert samples.ndim == 1
    assert len(samples) == TARGET_RATE
    assert duration_seconds(samples) == 1.0
    # The tone survives the resampling at about the same loudness.
    assert 0.18 < np.abs(samples[1000:-1000]).max() < 0.22


def test_audio_already_at_16k_is_not_resampled():
    original = decode_audio(_tone(TARGET_RATE, 0.5, channels=1))
    assert len(original) == TARGET_RATE // 2


def test_encode_wav_round_trips():
    samples = decode_audio(_tone(TARGET_RATE, 0.25, channels=1))
    wav = encode_wav(samples)
    info = soundfile.info(io.BytesIO(wav))
    assert (info.samplerate, info.channels, info.subtype) == (TARGET_RATE, 1, "PCM_16")
    assert np.allclose(decode_audio(wav), samples, atol=1e-3)
