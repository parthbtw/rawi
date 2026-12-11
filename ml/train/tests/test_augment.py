"""The festival noise switch."""

from __future__ import annotations

import numpy as np

from rawi_train.augment import PROBABILITY, NoisyClips, augment
from rawi_train.data import sample_clips


def test_noise_changes_the_audio_and_never_the_text_or_the_length():
    clips = sample_clips(8)
    noisy = NoisyClips(clips, seed=1, epoch=0)
    changed = 0
    for index, clean in enumerate(clips):
        heard = noisy[index]
        assert heard.id == clean.id and heard.text == clean.text
        assert heard.audio.shape == clean.audio.shape
        assert heard.audio.dtype == np.float32
        assert np.isfinite(heard.audio).all()
        assert float(np.max(np.abs(heard.audio))) <= 1.0
        changed += not np.array_equal(heard.audio, clean.audio)
    assert changed >= 1
    assert len(noisy) == len(clips)


def test_about_half_of_the_clips_are_left_clean():
    clips = sample_clips(4)
    kept = 0
    for index in range(400):
        rng = np.random.default_rng(index)
        kept += augment(clips[index % 4], clips, rng) is clips[index % 4]
    assert abs(kept / 400 - (1 - PROBABILITY)) < 0.08


def test_the_noise_depends_only_on_seed_epoch_and_position():
    clips = sample_clips(8)

    def heard(seed, epoch):
        noisy = NoisyClips(clips, seed=seed, epoch=epoch)
        return [noisy[index].audio for index in range(len(clips))]

    def same(one, two):
        return all(np.array_equal(a, b) for a, b in zip(one, two, strict=True))

    assert same(heard(1, 0), heard(1, 0))
    assert not same(heard(1, 0), heard(1, 1))
    assert not same(heard(1, 0), heard(2, 0))


def test_speech_stays_louder_than_the_noise_that_is_added():
    clips = sample_clips(8)
    for index in range(60):
        rng = np.random.default_rng(1000 + index)
        clean = clips[index % 8]
        heard = augment(clean, clips, rng)
        if heard is clean:
            continue
        # The original clip is still the main thing in the mix.
        likeness = np.corrcoef(clean.audio, heard.audio)[0, 1]
        assert likeness > 0.5, index


def test_an_empty_clip_is_left_alone():
    clip = sample_clips(1)[0]
    empty = type(clip)(clip.id, clip.source, np.zeros(0, dtype=np.float32), clip.text)
    assert augment(empty, [clip], np.random.default_rng(0)) is empty
