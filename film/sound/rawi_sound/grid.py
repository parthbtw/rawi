"""The film's time grid: 120 beats a minute at 48 kHz, 120 bars, 240 seconds.

One beat is exactly 24,000 samples, so every rhythmic event can sit on the grid
at sample accuracy. Bars and beats are counted from 1, the way the film's beat
map counts them. Bar 1 beat 1 is sample 0.
"""

from __future__ import annotations

SR = 48_000
BPM = 120
BEAT = SR * 60 // BPM  # 24,000 samples
BAR = BEAT * 4  # 96,000 samples, 2 seconds
SIXTEENTH = BEAT // 4  # 6,000 samples
EIGHTH = BEAT // 2  # 12,000 samples
BARS = 120
TOTAL = BAR * BARS  # 11,520,000 samples, 240 seconds

# Scene number: (first bar, last bar), both counted from 1 and inclusive.
SCENES: dict[int, tuple[int, int]] = {
    1: (1, 4),
    2: (5, 13),
    3: (14, 18),
    4: (19, 38),
    5: (39, 49),
    6: (50, 65),
    7: (66, 80),
    8: (81, 88),
    9: (89, 102),
    10: (103, 111),
    11: (112, 120),
}

SCENE_NAMES: dict[int, str] = {
    1: "Silence, then a voice",
    2: "The problem",
    3: "The reveal",
    4: "Listen",
    5: "Heritage words",
    6: "The stall",
    7: "The Majlis",
    8: "Everything else",
    9: "The proof",
    10: "Who gains",
    11: "The end",
}


def at(bar: int, beat: float = 1.0) -> int:
    """Sample index of a bar and beat, both counted from 1."""
    return (bar - 1) * BAR + round((beat - 1.0) * BEAT)


def step(bar: int, sixteenth: float) -> int:
    """Sample index of a sixteenth note step (0 to 15) inside a bar."""
    return (bar - 1) * BAR + round(sixteenth * SIXTEENTH)


def seconds(sample: int) -> float:
    return sample / SR


def scene_span(scene: int) -> tuple[int, int]:
    """First sample and one past the last sample of a scene."""
    first, last = SCENES[scene]
    return at(first), at(last + 1)
