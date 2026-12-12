"""The pauses switch: stretches without speech, quieter speech, no speech."""

from __future__ import annotations

import numpy as np

from rawi_train import pauses
from rawi_train.config import SAMPLE_RATE
from rawi_train.data import Clip, sample_clips
from rawi_train.pauses import NO_SPEECH, PAUSE, PLAIN, PausedClips, plan


def _plans(count: int = 4000, seconds: float = 6.0, epoch: int = 0):
    return [plan(1, epoch, index, seconds) for index in range(count)]


def _speech(seconds: float, peak: float = 0.5) -> Clip:
    time = np.arange(round(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    audio = (peak * np.sin(2 * np.pi * 220 * time)).astype(np.float32)
    return Clip("clip-0", "sample", audio, "one two three")


def test_the_shares_of_paused_and_speech_free_clips_are_as_documented():
    plans = _plans()
    share = {kind: sum(p.kind == kind for p in plans) / len(plans) for kind in KINDS}
    assert abs(share[NO_SPEECH] - pauses.NO_SPEECH_SHARE) < 0.015
    assert abs(share[PAUSE] - pauses.PAUSE_SHARE) < 0.03
    paused = [p for p in plans if p.kind == PAUSE]
    quieter = sum(p.peak is not None for p in paused) / len(paused)
    assert abs(quieter - pauses.QUIET_SHARE) < 0.04
    silent = sum(p.noise == 0.0 for p in paused) / len(paused)
    assert abs(silent - pauses.SILENT_SHARE) < 0.04


KINDS = (PLAIN, PAUSE, NO_SPEECH)


def test_no_clip_grows_past_the_limit_and_a_long_clip_is_left_alone():
    for seconds in (0.6, 6.0, 20.0, 27.4):
        for planned in _plans(600, seconds):
            assert planned.seconds <= pauses.MAX_SECONDS + 1e-9
            if planned.kind == PAUSE:
                assert planned.lead + planned.tail >= pauses.MIN_PAUSE_SECONDS - 1e-9
                assert (
                    abs(seconds + planned.lead + planned.tail - planned.seconds) < 1e-9
                )
    # A clip with less than two seconds of room gets no pause at all.
    assert {p.kind for p in _plans(600, 28.0)} == {PLAIN, NO_SPEECH}
    assert all(p.seconds == 28.0 for p in _plans(600, 28.0) if p.kind == PLAIN)


def test_most_pauses_come_before_the_speech():
    paused = [p for p in _plans() if p.kind == PAUSE]
    before = sum(p.lead > 0 for p in paused) / len(paused)
    after_only = sum(p.lead == 0 for p in paused) / len(paused)
    assert before > 0.7
    assert 0.1 < after_only < 0.3


def test_a_paused_clip_keeps_its_speech_and_text_in_the_planned_place():
    clip = _speech(4.0)
    planned = pauses.Plan(PAUSE, seconds=14.0, lead=7.0, tail=3.0, noise=0.0)
    heard = pauses.apply(clip, planned, np.random.default_rng(0))
    lead = 7 * SAMPLE_RATE
    assert heard.id == clip.id and heard.text == clip.text
    assert heard.audio.dtype == np.float32
    assert len(heard.audio) == 14 * SAMPLE_RATE
    assert np.array_equal(heard.audio[lead : lead + len(clip.audio)], clip.audio)
    assert not heard.audio[:lead].any()
    assert not heard.audio[lead + len(clip.audio) :].any()


def test_a_quieter_clip_is_scaled_down_and_never_up():
    clip = _speech(2.0, peak=0.5)
    quiet = pauses.Plan(PAUSE, seconds=6.0, lead=4.0, peak=0.05)
    heard = pauses.apply(clip, quiet, np.random.default_rng(0))
    assert abs(float(np.max(np.abs(heard.audio))) - 0.05) < 1e-6
    # A clip that is already quieter than the planned peak is not made louder.
    soft = _speech(2.0, peak=0.02)
    heard = pauses.apply(soft, quiet, np.random.default_rng(0))
    assert abs(float(np.max(np.abs(heard.audio))) - 0.02) < 1e-6


def test_noise_fills_the_wait_and_stays_well_below_the_speech():
    clip = _speech(2.0, peak=0.5)
    planned = pauses.Plan(PAUSE, seconds=12.0, lead=10.0, noise=0.01, colour=0.5)
    heard = pauses.apply(clip, planned, np.random.default_rng(3))
    wait = heard.audio[: 10 * SAMPLE_RATE]
    assert 0.005 < float(np.std(wait)) < 0.02
    # Under quiet speech the noise is turned down with it.
    quiet = pauses.Plan(PAUSE, seconds=12.0, lead=10.0, noise=0.01, peak=0.04)
    heard = pauses.apply(clip, quiet, np.random.default_rng(3))
    assert float(np.std(heard.audio[: 10 * SAMPLE_RATE])) < 0.04 / 20 * 1.2
    assert float(np.max(np.abs(heard.audio))) <= 1.0


def test_a_speech_free_clip_has_no_text_and_none_of_the_speech():
    clip = _speech(3.0)
    for level in (0.0, 0.01):
        planned = pauses.Plan(NO_SPEECH, seconds=9.5, noise=level, colour=1.0)
        heard = pauses.apply(clip, planned, np.random.default_rng(1))
        assert heard.text == ""
        assert heard.id != clip.id and heard.id.startswith(clip.id)
        assert len(heard.audio) == round(9.5 * SAMPLE_RATE)
        assert abs(float(np.std(heard.audio)) - level) < 1e-4
        assert float(np.max(np.abs(heard.audio))) < 0.2


def test_the_pauses_depend_only_on_seed_epoch_and_position():
    clips = sample_clips(8)
    durations = [clip.duration for clip in clips]

    def heard(seed, epoch):
        paused = PausedClips(clips, durations, seed=seed, epoch=epoch)
        return [paused[index] for index in range(len(clips))]

    def same(one, two):
        return all(
            a.text == b.text and np.array_equal(a.audio, b.audio)
            for a, b in zip(one, two, strict=True)
        )

    assert same(heard(1, 0), heard(1, 0))
    assert not same(heard(1, 0), heard(1, 1))
    assert not same(heard(1, 0), heard(2, 0))


def test_the_lengths_of_an_epoch_are_known_before_any_audio_is_read():
    clips = sample_clips(8) * 12
    durations = [clip.duration for clip in clips]
    planned = pauses.epoch_seconds(durations, seed=5, epoch=2)
    paused = PausedClips(clips, durations, seed=5, epoch=2)
    assert len(paused) == len(clips)
    kinds = set()
    for index, seconds in enumerate(planned):
        heard = paused[index]
        kinds.add(plan(5, 2, index, durations[index]).kind)
        assert abs(heard.duration - seconds) < 1e-3
    assert kinds == set(KINDS)


def test_the_shares_and_limits_are_the_ones_the_readme_gives():
    from pathlib import Path

    assert (pauses.PAUSE_SHARE, pauses.NO_SPEECH_SHARE) == (0.45, 0.06)
    assert pauses.QUIET_SHARE == 0.5 and pauses.SILENT_SHARE == 0.3
    assert pauses.MAX_SECONDS == 29.5
    assert pauses.MIN_PAUSE_SECONDS == pauses.MIN_NO_SPEECH_SECONDS == 2.0
    assert pauses.QUIET_PEAKS == (0.03, 0.3)
    readme = Path(__file__).parents[1] / "README.md"
    text = " ".join(readme.read_text(encoding="utf-8").split())
    assert "about 45 in 100 clips get a stretch of silence or faint noise" in text
    assert "up to 29.5 seconds in all" in text
    assert "About 6 in 100 clips are swapped for a clip with no speech" in text
