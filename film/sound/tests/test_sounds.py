"""Every designed sound meets the delivery rules, and the meters are right."""

import numpy as np
import pytest

from rawi_sound import instruments as ins
from rawi_sound import sfx
from rawi_sound.grid import BAR, SR
from rawi_sound.measure import (
    first_sound,
    integrated_lufs,
    sample_peak_db,
    small_speaker_loss,
    true_peak_db,
)


@pytest.fixture(scope="module")
def sounds():
    return sfx.catalogue()


def test_the_set_is_complete(sounds):
    names = [name for name, _, _ in sounds]
    assert len(names) == len(set(names)) == 35
    for wanted in ("thread-pluck-06", "weave-tick-08", "stamp-02", "paper-slide-02"):
        assert wanted in names
    for wanted in ("low-hit-03", "whoosh-05", "rise-2s", "rise-4s", "split-01"):
        assert wanted in names
    for wanted in ("tap-02", "open-01", "fold-01"):
        assert wanted in names


def test_each_sound_is_stereo_peaks_at_minus_6_and_starts_at_once(sounds):
    for name, x, _ in sounds:
        assert x.ndim == 2 and x.shape[1] == 2, name
        assert np.all(np.isfinite(x)), name
        assert abs(sample_peak_db(x) + 6.0) < 0.01, name
        # No dead air at the head: something sounds within 5 ms.
        assert 0 <= first_sound(x, -60.0) < 0.005 * SR, name
        assert float(np.abs(x[0]).max()) < 0.05, f"{name} starts with a jump"
        assert float(np.abs(x[-1]).max()) < 0.01, f"{name} ends with a jump"


def test_risers_end_on_their_last_sample_and_fill_whole_bars(sounds):
    by_name = {name: x for name, x, _ in sounds}
    assert len(by_name["rise-2s"]) == BAR
    assert len(by_name["rise-4s"]) == 2 * BAR
    for name in ("rise-2s", "rise-4s"):
        x = by_name[name]
        # Loudness over each tenth of a second: the last one is the loudest.
        size = SR // 10
        power = (x**2).sum(axis=1).reshape(-1, size).mean(axis=1)
        assert int(np.argmax(power)) == len(power) - 1, name


def test_whooshes_are_loudest_near_the_end(sounds):
    by_name = {name: x for name, x, _ in sounds}
    for i, (dur, peak_at) in sfx.WHOOSH.items():
        x = by_name[f"whoosh-{i:02d}"]
        assert len(x) == round(dur * SR)
        loudest = int(np.argmax(np.abs(x).max(axis=1))) / SR
        assert abs(loudest - peak_at) < 0.08
        assert peak_at > 0.75 * dur


def test_instruments_are_finite_and_start_on_their_first_sample():
    made = [
        ins.pluck(62),
        ins.pluck(50, mute=0.8, dur=0.5),
        ins.dum(),
        ins.tek(),
        ins.tek(soft=True),
        ins.thump(),
        ins.low_hit(2),
        ins.click(0),
    ]
    for x in made:
        assert np.all(np.isfinite(x))
        top = float(np.max(np.abs(x)))
        first = int(np.argmax(np.abs(x) > 0.05 * top))
        assert first < 0.002 * SR


def test_loudness_meter_reads_a_reference_tone_correctly():
    # A 1 kHz sine at -20 dBFS in both channels is -20 LUFS by definition.
    t = np.arange(10 * SR) / SR
    tone = 0.1 * np.sin(2.0 * np.pi * 1000.0 * t)
    stereo = np.stack([tone, tone], axis=1)
    assert abs(integrated_lufs(stereo) + 20.0) < 0.1
    assert abs(true_peak_db(stereo) + 20.0) < 0.1


def test_small_speaker_meter_takes_the_low_end_and_leaves_the_rest():
    t = np.arange(2 * SR) / SR
    low = 0.3 * np.sin(2.0 * np.pi * 80.0 * t)
    lost = small_speaker_loss(low)
    assert lost["phone"] < lost["laptop"] < -10.0
    high = 0.3 * np.sin(2.0 * np.pi * 2000.0 * t)
    kept = small_speaker_loss(high)
    assert abs(kept["phone"]) < 0.2 and abs(kept["laptop"]) < 0.2
    # The loudest stretch of a short sound is measured the same way.
    assert small_speaker_loss(low, seconds=0.4)["phone"] < -20.0


def test_sounds_the_cue_sheet_uses_keep_their_length(sounds):
    lengths = {name: len(x) for name, x, _ in sounds}
    assert len(sfx.HELD_LENGTH) == 7
    for name, samples in sfx.HELD_LENGTH.items():
        assert lengths[name] == samples, name


def test_the_deep_sounds_keep_a_part_that_a_phone_plays(sounds):
    # The most that the phone stand-in may take from each kind, in dB.
    least = {"low-hit": -12.0, "stamp": -10.5, "tap": -5.0}
    checked = 0
    for name, x, _ in sounds:
        for kind, limit in least.items():
            if name.startswith(kind):
                lost = small_speaker_loss(x, seconds=sfx.LOUDEST_SECONDS)
                assert lost["phone"] >= limit, (name, lost)
                assert lost["phone"] <= lost["laptop"] <= 0.0, (name, lost)
                checked += 1
    assert checked == 7
