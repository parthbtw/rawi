"""Cutting long quiet stretches out of a clip and putting times back."""

from __future__ import annotations

import numpy as np
import pytest
from samples import hiss, quiet, tone

from rawi_asr.lines import Word
from rawi_asr.quiet import BLEND_SECONDS, KEPT_QUIET_SECONDS, cut_quiet

RATE = 16000
# A sentence at 30 to 33 seconds, another at 60 to 64, then 40 seconds more.
CLIP = np.concatenate([quiet(30.0), tone(3.0), quiet(27.0), tone(4.0), quiet(40.0)])
STRETCHES = [(0.0, 30.0), (33.0, 60.0), (64.0, 104.0)]


def test_nothing_to_cut_gives_nothing_back():
    assert cut_quiet(CLIP, []) is None
    # Shorter than what is kept at its two sides.
    assert cut_quiet(CLIP, [(40.0, 41.5)]) is None


def test_each_stretch_is_shortened_to_what_is_kept_at_its_sides():
    short = cut_quiet(CLIP, STRETCHES)
    assert short is not None
    # Nothing is kept at the start and the end of the clip, so there is
    # one join, between the two sentences.
    expected = 1.0 + 3.0 + 2.0 + 4.0 + 1.0 - BLEND_SECONDS
    assert len(short.samples) / RATE == pytest.approx(expected, abs=0.001)
    assert short.removed_seconds == pytest.approx(104.0 - expected, abs=0.001)
    assert short.samples.dtype == CLIP.dtype
    assert KEPT_QUIET_SECONDS == 1.0


def test_the_speech_itself_is_untouched():
    short = cut_quiet(CLIP, STRETCHES)
    assert short is not None
    np.testing.assert_array_equal(
        short.samples[1 * RATE : 4 * RATE], CLIP[30 * RATE : 33 * RATE]
    )
    second = round((1.0 + 3.0 + 2.0 - BLEND_SECONDS) * RATE)
    np.testing.assert_array_equal(
        short.samples[second : second + 4 * RATE], CLIP[60 * RATE : 64 * RATE]
    )


def test_words_get_their_times_in_the_clip_back():
    short = cut_quiet(CLIP, STRETCHES)
    assert short is not None
    # In the short audio the sentences are at 1 to 4 and near 6 to 10.
    first = short.in_clip(Word(1.0, 1.5, "a"))
    assert (first.start, first.end) == pytest.approx((30.0, 30.5))
    second = short.in_clip(Word(6.49, 7.0, "b"))
    assert (second.start, second.end) == pytest.approx((60.5, 61.01))
    last = short.in_clip(Word(9.5, 9.99, "c"))
    assert (last.start, last.end) == pytest.approx((63.51, 64.0))
    assert last.text == "c"


def test_a_word_over_a_cut_stays_on_the_side_of_its_middle():
    short = cut_quiet(CLIP, STRETCHES)
    assert short is not None
    # The cut between the sentences is at 5 seconds of the short audio:
    # 34 seconds of the clip on its left, 59 on its right.
    left = short.in_clip(Word(4.2, 5.2, "a"))
    assert left.start == pytest.approx(33.2)
    assert left.end == pytest.approx(34.0)
    right = short.in_clip(Word(4.9, 6.3, "b"))
    assert right.start == pytest.approx(59.0, abs=0.02)
    assert right.end == pytest.approx(60.3, abs=0.02)
    assert right.end > right.start


def test_a_time_past_the_end_of_the_short_audio_stays_inside_the_clip():
    short = cut_quiet(CLIP, STRETCHES)
    assert short is not None
    late = short.in_clip(Word(10.5, 30.0, "a"))
    assert late.end == pytest.approx(65.0)
    assert late.start <= late.end


def test_a_stretch_in_the_middle_only():
    clip = np.concatenate([tone(2.0), quiet(10.0), tone(2.0)])
    short = cut_quiet(clip, [(2.0, 12.0)])
    assert short is not None
    assert len(short.samples) / RATE == pytest.approx(6.0 - BLEND_SECONDS, abs=0.001)
    word = short.in_clip(Word(4.2, 4.6, "a"))
    assert (word.start, word.end) == pytest.approx((12.21, 12.61), abs=0.001)


def test_a_wait_just_over_the_limit_keeps_a_second_at_each_side():
    clip = np.concatenate([tone(3.0), quiet(6.5), tone(3.0)])
    short = cut_quiet(clip, [(3.0, 9.5)])
    assert short is not None
    assert short.removed_seconds == pytest.approx(4.5 + BLEND_SECONDS, abs=0.001)
    np.testing.assert_array_equal(short.samples[: 4 * RATE], clip[: 4 * RATE])
    second = round((5.0 - BLEND_SECONDS) * RATE)
    np.testing.assert_array_equal(short.samples[second:], clip[round(9.5 * RATE) :])
    word = short.in_clip(Word(5.2, 5.6, "a"))
    assert (word.start, word.end) == pytest.approx((9.71, 10.11), abs=0.001)


def test_the_join_makes_no_click():
    # A low hum whose two sides do not line up where they are joined.
    times = np.arange(20 * RATE) / RATE
    hum = (0.05 * np.sin(2 * np.pi * 50.0 * times)).astype(np.float32)
    short = cut_quiet(hum, [(2.0, 18.005)])
    assert short is not None
    steps = np.abs(np.diff(short.samples))
    assert steps.max() < 3 * np.abs(np.diff(hum)).max()


def test_stretches_that_touch_are_cut_as_one_run():
    clip = quiet(40.0) + hiss(40.0, level=0.003)
    clip[30 * RATE :] += tone(10.0)
    short = cut_quiet(clip, [(0.0, 12.0), (12.0, 30.0)])
    assert short is not None
    # A second is kept on both sides of where the two stretches meet.
    assert len(short.samples) / RATE == pytest.approx(
        2.0 + 1.0 + 10.0 - BLEND_SECONDS, abs=0.001
    )
