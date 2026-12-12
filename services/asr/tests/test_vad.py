"""Finding where a clip holds speech."""

from __future__ import annotations

import itertools

import numpy as np
import pytest
from samples import hiss, quiet, tone

from rawi_asr.vad import (
    quiet_stretches,
    share_inside,
    speech_regions,
    split_long_regions,
    steady_until,
)


def test_silence_has_no_speech():
    assert speech_regions(quiet(5.0)) == []
    assert speech_regions(np.zeros(0, dtype=np.float32)) == []


def test_steady_low_noise_has_no_speech():
    assert speech_regions(hiss(5.0)) == []


def test_very_faint_sound_has_no_speech():
    assert speech_regions(tone(3.0, level=0.0005)) == []


def test_two_bursts_give_two_regions_at_the_right_times():
    clip = np.concatenate([quiet(1.0), tone(2.0), quiet(2.0), tone(3.0), quiet(0.5)])
    regions = speech_regions(clip)
    assert len(regions) == 2
    (first_start, first_end), (second_start, second_end) = regions
    assert first_start == pytest.approx(1.0, abs=0.15)
    assert first_end == pytest.approx(3.0, abs=0.15)
    assert second_start == pytest.approx(5.0, abs=0.15)
    assert second_end == pytest.approx(8.0, abs=0.15)


def test_bursts_are_found_over_room_noise():
    clip = np.concatenate([quiet(1.0), tone(2.0), quiet(2.0), tone(3.0), quiet(0.5)])
    regions = speech_regions(clip + hiss(8.5, level=0.003))
    assert len(regions) == 2
    assert regions[0][0] == pytest.approx(1.0, abs=0.15)
    assert regions[1][1] == pytest.approx(8.0, abs=0.15)


def test_a_short_dip_does_not_split_a_region():
    clip = np.concatenate([tone(1.0), quiet(0.2), tone(1.0)])
    assert len(speech_regions(clip)) == 1
    assert len(speech_regions(clip, min_silence=0.1)) == 2


def test_a_click_is_not_speech():
    clip = np.concatenate([quiet(1.0), tone(0.04), quiet(1.0), tone(1.0)])
    regions = speech_regions(clip)
    assert len(regions) == 1
    assert regions[0][0] > 1.5


def test_regions_stay_inside_the_clip_and_in_order():
    clip = np.concatenate([tone(1.0), quiet(0.35), tone(1.0)])
    regions = speech_regions(clip)
    assert regions[0][0] == 0.0
    assert regions[-1][1] <= 2.35
    for (_, end), (start, _) in itertools.pairwise(regions):
        assert start >= end


def test_a_long_region_is_cut_at_its_quietest_moment():
    # Ten seconds of sound with one faint second in the middle.
    clip = np.concatenate([tone(4.5), tone(1.0, level=0.05), tone(4.5)])
    pieces = split_long_regions([(0.0, 10.0)], clip, max_seconds=7.0)
    assert len(pieces) == 2
    assert pieces[0][0] == 0.0
    assert pieces[1][1] == 10.0
    assert pieces[0][1] == pieces[1][0]
    assert 4.5 <= pieces[0][1] <= 5.5


def test_short_regions_are_left_alone():
    assert split_long_regions([(1.0, 3.0)], tone(4.0), max_seconds=7.0) == [(1.0, 3.0)]


def test_every_piece_of_a_very_long_region_fits_the_limit():
    pieces = split_long_regions([(0.0, 60.0)], tone(60.0), max_seconds=7.0)
    assert pieces[0][0] == 0.0
    assert pieces[-1][1] == 60.0
    assert all(end - start <= 7.0 for start, end in pieces)
    assert all(a[1] == b[0] for a, b in itertools.pairwise(pieces))


def test_share_inside_counts_spans_whose_middle_is_in_a_region():
    regions = [(1.0, 3.0), (5.0, 8.0)]
    assert share_inside([(1.2, 1.6), (5.5, 6.0)], regions) == 1.0
    assert share_inside([(1.2, 1.6), (3.5, 4.5)], regions) == 0.5
    assert share_inside([(3.5, 4.5)], regions) == 0.0
    assert share_inside([], regions) == 1.0


def test_loud_steady_sound_is_left_for_the_model_to_judge():
    # Only quiet steady noise is ruled out here. Anything loud may be
    # speech under music or a compressed recording.
    regions = speech_regions(tone(3.0))
    assert len(regions) == 1
    assert regions[0] == (0.0, 3.0)


def test_a_short_sentence_in_a_long_silent_recording_is_found():
    # Speech is under 2 % of the clip, so the level of the clip as a whole
    # is the level of silence.
    clip = np.concatenate([quiet(2.0), tone(1.0), quiet(57.0)])
    regions = speech_regions(clip)
    assert len(regions) == 1
    assert regions[0][0] == pytest.approx(2.0, abs=0.15)
    assert regions[0][1] == pytest.approx(3.0, abs=0.15)


def test_a_short_sentence_in_a_long_quiet_room_is_found():
    clip = np.concatenate([quiet(40.0), tone(1.0), quiet(1.0), tone(0.8), quiet(17.2)])
    regions = speech_regions(clip + hiss(60.0, level=0.003))
    assert len(regions) == 2
    assert regions[0][0] == pytest.approx(40.0, abs=0.15)
    assert regions[1][1] == pytest.approx(42.8, abs=0.15)


def test_a_click_in_a_long_silent_recording_is_not_speech():
    clip = np.concatenate([quiet(30.0), tone(0.04), quiet(30.0)])
    assert speech_regions(clip) == []
    assert speech_regions(clip + hiss(60.04, level=0.003)) == []


def test_long_steady_low_noise_still_has_no_speech():
    assert speech_regions(hiss(300.0)) == []


def test_one_second_of_speech_in_five_minutes_is_found():
    # Speech is a third of one percent of the clip.
    clip = np.concatenate([quiet(120.0), tone(1.0), quiet(179.0)])
    regions = speech_regions(clip)
    assert len(regions) == 1
    assert regions[0][0] == pytest.approx(120.0, abs=0.15)
    assert regions[0][1] == pytest.approx(121.0, abs=0.15)


@pytest.mark.parametrize("seconds", [0.001, 0.02, 0.05, 0.09])
def test_a_clip_shorter_than_any_speech_has_no_speech(seconds):
    assert speech_regions(tone(seconds)) == []
    assert speech_regions(quiet(seconds)) == []


def test_silence_and_even_hiss_are_steady_background():
    assert steady_until(quiet(30.0), 30.0)
    assert steady_until(hiss(30.0), 30.0)
    assert steady_until(hiss(30.0, level=0.001), 12.5)


def test_something_faint_that_stands_out_is_not_steady_background():
    faint = np.concatenate([quiet(5.0), tone(2.0, level=0.03), quiet(13.0)])
    assert not steady_until(faint + hiss(20.0), 20.0)
    assert not steady_until(np.concatenate([quiet(5.0), tone(2.0)]), 7.0)


def test_only_the_stretch_before_the_given_time_is_judged():
    samples = np.concatenate([quiet(10.0), tone(5.0)]) + hiss(15.0)
    assert steady_until(samples, 9.0)
    assert not steady_until(samples, 15.0)
    assert not steady_until(samples, 0.0)
    assert not steady_until(samples, -3.0)


def test_long_silence_around_speech_is_found_as_quiet_stretches():
    # The clip does not end on a whole frame of the loudness check.
    clip = np.concatenate(
        [quiet(30.0), tone(3.0), quiet(27.0), tone(4.0), quiet(40.013)]
    )
    for samples in (clip, clip + hiss(104.013, level=0.003)):
        lead, wait, tail = quiet_stretches(samples, speech_regions(samples))
        assert lead[0] == 0.0
        assert lead[1] == pytest.approx(30.0, abs=0.15)
        assert wait[0] == pytest.approx(33.0, abs=0.15)
        assert wait[1] == pytest.approx(60.0, abs=0.15)
        assert tail[0] == pytest.approx(64.0, abs=0.15)
        assert tail[1] == pytest.approx(104.013)


def test_a_pause_shorter_than_the_limit_is_not_a_quiet_stretch():
    clip = np.concatenate([quiet(4.5), tone(3.0), quiet(4.5), tone(4.0), quiet(4.5)])
    assert quiet_stretches(clip, speech_regions(clip)) == []
    assert quiet_stretches(clip, speech_regions(clip), min_seconds=4.0) != []


def test_a_stretch_stops_at_anything_that_stands_out():
    # A faint sound at 20 to 22 seconds, too quiet to count as speech.
    clip = np.concatenate(
        [quiet(20.0), tone(2.0, level=0.03), quiet(20.0), tone(3.0), quiet(0.5)]
    ) + hiss(45.5, level=0.01)
    regions = speech_regions(clip)
    assert len(regions) == 1
    before, after = quiet_stretches(clip, regions)
    assert before == (0.0, pytest.approx(20.0, abs=0.05))
    assert after[0] == pytest.approx(22.0, abs=0.05)
    assert after[1] == pytest.approx(42.0, abs=0.15)


def test_a_faint_sound_in_a_wait_after_speech_is_kept_at_its_own_time():
    # Speech at 0.5 to 3.5 seconds and at 25.5 to 28.5, and between them a
    # faint sound at 13.5 to 15.5 that is too quiet to count as speech.
    clip = np.concatenate(
        [
            quiet(0.5),
            tone(3.0),
            quiet(10.0),
            tone(2.0, level=0.03),
            quiet(10.0),
            tone(3.0),
            quiet(0.5),
        ]
    ) + hiss(29.0, level=0.01)
    regions = speech_regions(clip)
    assert len(regions) == 2
    before, after = quiet_stretches(clip, regions)
    assert before[0] == pytest.approx(3.5, abs=0.15)
    assert before[1] == pytest.approx(13.5, abs=0.05)
    assert after[0] == pytest.approx(15.5, abs=0.05)
    assert after[1] == pytest.approx(25.5, abs=0.15)


def test_a_wait_just_over_the_limit_is_a_quiet_stretch():
    clip = np.concatenate([tone(3.0), quiet(6.5), tone(3.0)])
    for samples in (clip, clip + hiss(12.5, level=0.003)):
        (wait,) = quiet_stretches(samples, speech_regions(samples))
        assert wait[0] == pytest.approx(3.0, abs=0.15)
        assert wait[1] == pytest.approx(9.5, abs=0.15)


def test_a_click_splits_a_quiet_stretch_and_is_kept_out_of_it():
    clip = np.concatenate([quiet(10.0), tone(0.04), quiet(10.0), tone(3.0)])
    first, second = quiet_stretches(clip + hiss(23.04, level=0.003), [(20.04, 23.04)])
    assert first[1] <= 10.0
    assert second[0] >= 10.04


def test_uneven_background_is_not_a_quiet_stretch():
    # Noise that swells and fades, as a passing car does.
    swell = 1.0 + 4.0 * np.abs(np.sin(np.arange(30 * 16000) / 16000 * np.pi / 3))
    clip = np.concatenate([hiss(30.0, level=0.003) * swell, tone(3.0)]).astype(
        np.float32
    )
    assert quiet_stretches(clip, [(30.0, 33.0)]) == []


def test_a_clip_with_no_room_between_regions_has_no_quiet_stretches():
    assert quiet_stretches(tone(3.0), [(0.0, 3.0)]) == []
    assert quiet_stretches(np.zeros(0, dtype=np.float32), []) == []
