from __future__ import annotations

import io

import numpy as np
import pytest
import soundfile as sf

from rawi_train.audio import decode_audio, seconds, to_mono_16k
from rawi_train.config import MAX_CLIP_SECONDS, MIN_CLIP_SECONDS, SOURCES
from rawi_train.data import (
    ClipStore,
    clips_from_rows,
    sample_clips,
    save_store,
    usable,
)
from rawi_train.text import training_text

MIXAT = SOURCES["mixat_train"]
CASABLANCA = SOURCES["casablanca_uae_validation"]
AL = "\N{ARABIC LETTER ALEF}\N{ARABIC LETTER LAM}"
ZAIN = "\N{ARABIC LETTER ZAIN}\N{ARABIC LETTER YEH}\N{ARABIC LETTER NOON}"


def _wav(duration: float, rate: int = 44_100, channels: int = 2) -> bytes:
    time = np.arange(int(duration * rate)) / rate
    tone = 0.3 * np.sin(2 * np.pi * 220 * time)
    samples = np.stack([tone] * channels, axis=1)
    buffer = io.BytesIO()
    sf.write(buffer, samples, rate, format="WAV", subtype="PCM_16")
    return buffer.getvalue()


def test_mixat_brackets_become_word_breaks_as_in_scoring():
    assert training_text(MIXAT, f"{AL}[Business]  {ZAIN}") == f"{AL} Business {ZAIN}"
    assert training_text(MIXAT, "[Okay] [so]") == "Okay so"


def test_brackets_are_kept_for_sources_that_do_not_mark_english():
    assert training_text(CASABLANCA, f" {ZAIN} [x] ") == f"{ZAIN} [x]"


def test_text_is_composed_and_whitespace_collapsed():
    decomposed = "\N{ARABIC LETTER ALEF}\N{ARABIC HAMZA ABOVE}"
    composed = "\N{ARABIC LETTER ALEF WITH HAMZA ABOVE}"
    assert training_text(CASABLANCA, f"{decomposed}\n\t{ZAIN}") == f"{composed} {ZAIN}"


def test_stereo_44k_audio_becomes_mono_16k():
    audio = decode_audio(_wav(2.0))
    assert audio.dtype == np.float32
    assert audio.ndim == 1
    assert seconds(audio) == pytest.approx(2.0, abs=0.001)
    assert 0.25 < np.abs(audio).max() < 0.35


def test_audio_already_at_16k_is_not_resampled():
    samples = np.linspace(-0.5, 0.5, 1600, dtype=np.float32)
    assert np.array_equal(to_mono_16k(samples, 16_000), samples)


@pytest.mark.parametrize(
    ("duration", "text", "expected"),
    [
        (MIN_CLIP_SECONDS, "x", True),
        (MAX_CLIP_SECONDS, "x", True),
        (MIN_CLIP_SECONDS - 0.01, "x", False),
        (MAX_CLIP_SECONDS + 0.01, "x", False),
        (5.0, "  ", False),
    ],
)
def test_only_clips_inside_the_length_limits_with_text_are_usable(
    duration, text, expected
):
    assert usable(duration, text) is expected


def test_rows_become_clips_with_ids_from_their_row_number():
    rows = [
        {"audio": {"bytes": _wav(1.0)}, "transcript": "[One] two", "duration_ms": 1000},
        {"audio": {"bytes": _wav(1.0)}, "transcript": "", "duration_ms": 1000},
        # Listed as too long: skipped without decoding its (invalid) audio.
        {"audio": {"bytes": b"not audio"}, "transcript": "x", "duration_ms": 31_000},
        {"audio": {"bytes": _wav(0.2)}, "transcript": "x", "duration_ms": 200},
        # Listed as usable but really too short once decoded.
        {"audio": {"bytes": _wav(0.2)}, "transcript": "x", "duration_ms": 2000},
        {"audio": {"bytes": _wav(1.5)}, "transcript": "three", "duration_ms": 1500},
    ]
    clips = list(clips_from_rows(MIXAT, rows))
    assert [clip is None for clip in clips] == [False, True, True, True, True, False]
    assert clips[0].id == "mixat_train-00000"
    assert clips[0].text == "One two"
    assert clips[0].source == "mixat_train"
    assert clips[5].id == "mixat_train-00005"
    assert clips[5].duration == pytest.approx(1.5, abs=0.001)


def test_casablanca_durations_are_read_in_seconds():
    rows = [{"audio": {"bytes": _wav(1.0)}, "transcription": "x", "duration": 1.0}]
    (clip,) = clips_from_rows(CASABLANCA, rows)
    assert clip.id == "casablanca_uae_validation-00000"


def test_a_store_gives_back_the_clips_it_was_given(tmp_path):
    clips = sample_clips(5)
    save_store(tmp_path / "store", clips)
    store = ClipStore(tmp_path / "store")
    assert len(store) == 5
    assert store.durations == [clip.duration for clip in clips]
    for saved, clip in zip(store, clips, strict=True):
        assert (saved.id, saved.source, saved.text) == (clip.id, clip.source, clip.text)
        assert saved.audio.dtype == np.float32
        assert np.allclose(saved.audio, clip.audio, atol=1e-4)


def test_sample_clips_are_usable_and_marked_as_samples():
    clips = sample_clips(8)
    assert len({clip.id for clip in clips}) == 8
    for clip in clips:
        assert clip.source == "sample"
        assert usable(clip.duration, clip.text)
        assert "[" not in clip.text
