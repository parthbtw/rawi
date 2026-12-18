"""The grid is exact, and every rhythmic event of the score sits on it."""

from rawi_sound.grid import BAR, BARS, BEAT, SIXTEENTH, SR, TOTAL, at, scene_span, step
from rawi_sound.music import CHORDS, Score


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
