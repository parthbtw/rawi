"""The grid is exact, and every rhythmic event of the score sits on it."""

import numpy as np

from rawi_sound.grid import BAR, BARS, BEAT, SIXTEENTH, SR, TOTAL, at, scene_span, step
from rawi_sound.music import (
    CHORDS,
    PAD,
    PAD_CORNER,
    PAD_OPEN_CORNER,
    Score,
    pad_voices,
)


def test_grid_is_120_bpm_at_48_khz():
    assert BEAT == 24_000
    assert BAR == 96_000
    assert BARS * BAR == TOTAL == 240 * SR == 11_520_000
    assert at(1) == 0
    assert at(5) == 8 * SR
    assert at(14) == 26 * SR
    assert at(14, 2.5) == step(14, 6) == int(26.75 * SR)
    assert at(120) == 238 * SR
    assert scene_span(4) == (36 * SR, 76 * SR)


def test_every_bar_from_5_to_116_has_a_chord():
    assert set(range(5, 117)) <= set(CHORDS)


def test_drums_and_pulse_start_on_the_sixteenth_grid():
    score = Score()
    score.write()
    starts = score.starts()
    for name in ("pulse", "perc"):
        assert starts[name], name
        off = [s for s in starts[name] if s % SIXTEENTH]
        assert off == [], f"{name} has events off the grid: {off[:5]}"
    # Nothing sounds in bars 1 and 2.
    for name, positions in starts.items():
        assert min(positions) >= at(3), name


def test_every_placed_sound_starts_and_ends_at_zero():
    # A sound that started or stopped away from zero would click.
    score = Score()
    score.write()
    for name, stem in score.stems.items():
        assert stem.edge < 1e-4, f"{name} holds a sound that starts or ends on a jump"


def test_plucks_are_on_the_grid_apart_from_grace_notes_and_strums():
    score = Score()
    score.write()
    grace = int(0.075 * SR)
    strum = {i * int(0.017 * SR) for i in range(1, 6)} | {
        i * int(0.012 * SR) for i in range(1, 4)
    }
    for start in score.starts()["pluck"]:
        late = start % SIXTEENTH
        assert late == 0 or late == SIXTEENTH - grace or late in strum, start


def test_the_open_pad_holds_each_chord_an_octave_higher_too():
    for chord, notes in PAD.items():
        dark = pad_voices(chord)
        assert [midi for midi, _, _ in dark] == list(notes)
        assert all(corner == PAD_CORNER for _, corner, _ in dark)
        opened = pad_voices(chord, open_up=True)
        assert [midi for midi, _, _ in opened] == [*notes, *(n + 12 for n in notes)]
        assert all(corner == PAD_OPEN_CORNER for _, corner, _ in opened)
        # The lower half of the open pad is the dark pad's own balance.
        assert [db for _, _, db in opened[: len(notes)]] == [db for _, _, db in dark]
    assert PAD_OPEN_CORNER > 400.0 > PAD_CORNER


def test_the_music_carries_the_still_card_to_the_fold():
    # The mark opens with a strum on the bar line at 3:44.0. Then the card
    # stands still from 3:47.3 to the fold at 3:57.6, and the held D and the
    # low tone sound all through it.
    score = Score()
    score.write()
    assert at(113) in score.starts()["pluck"]
    for name in ("strings", "bass"):
        dry = score.stems[name].dry
        for start in range(int(227.3 * SR), int(237.5 * SR), SR // 2):
            window = dry[start : start + SR // 2]
            level = 10.0 * np.log10(float(np.mean(window**2)) + 1e-30)
            assert level > -60.0, (name, start / SR, level)
