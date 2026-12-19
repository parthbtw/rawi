"""The score of the Rawi launch film: 120 bars at 120 beats a minute.

The music is in D minor. Four chords carry it (D minor, B flat, F, C) and one
short plucked motif runs through it: three notes that open upwards, then a
fall that touches E flat before it lands on D. A hand drum answers with a
three, three, two pattern. Everything is placed on the film's beat grid at
sample accuracy.

`build()` returns the five stems. Each stem already carries its own echo and
room, so the stems add up to the full mix exactly.
"""

from __future__ import annotations

import json
from itertools import pairwise
from pathlib import Path

import numpy as np

from . import instruments as ins
from .dsp import (
    convolve,
    db_to_lin,
    highpass,
    lowpass,
    pan,
    ping_pong,
    reverb_ir,
    shelf,
    soft_knee,
)
from .grid import BAR, BEAT, EIGHTH, SCENES, SIXTEENTH, SR, TOTAL, at, step
from .measure import (
    SPEECH_BAND,
    loudest_stretch_lufs,
    loudness_of,
    quietest_second_db,
    speech_band,
)

STEMS = ("pulse", "perc", "bass", "strings", "pluck")

# Event levels in dB. They set the balance inside each stem. The balance
# between the stems is set scene by scene from the targets below.
LEVEL = {
    "thump": -13.0,
    "thump_soft": -14.0,
    "mute": -15.0,
    "click": -20.0,
    "dum": -10.0,
    "tek": -7.5,
    "ka": -11.5,
    "shaker": -13.5,
    "jingle": -15.5,
    "clap": -12.0,
    "hit": -13.0,
    "riser": -17.0,
    "bass": -13.0,
    "drone": -27.0,
    "mid": -22.0,
    "low": -23.0,
    "high": -23.0,
    "melody": -17.0,
    "ostinato": -21.0,
    "pad": -17.0,
    "air": -27.0,
    "pluck": -9.0,
}

# Moments of the picture that the score is built around, as bar numbers. Bar
# n starts (n - 1) * 2 seconds into the film. When the picture moves, these
# three numbers move with it and the score follows.
FACTS_BAR = 33  # scene 4: the first fact appears on this bar line, 1:04.0
ROOM_BAR = 70  # scene 7: the picture opens from one phone to the room, 2:18.0
# scene 7: the strings take the motif on this bar line, 2:26.0. The three
# phones arrive two beats before it, at 2:25.0, and the three languages are
# named on the beats after that: 2:25.5, 2:26.5 and 2:27.5.
LANGUAGES_BAR = 74

# How loud each stem should be in each scene. A plain number is a loudness in
# LUFS, close to what the finished file holds: the stem is measured over the
# scene (or over the bars given) and one trim is set to meet it. A stem with
# no number keeps the trim it had in the scene before. A number written with
# a j (6.0j) is a plain trim in dB. The drums and the pulse of the groove
# scenes use it, so that the size of every stroke is set directly and the
# strokes fit under the ceiling by their own size, not by being squeezed.
# The strings and the plucked string of scenes 5 and 6 use it too: their
# phrases are placed around the voices, so the bars of a measured stretch
# would hold other notes each time a voice moves, and the level with them.
# Scene 8 is the loudest point of the film; scenes 4 and 9 sit far below it,
# under the voice and under the numbers.
TARGET: dict[int, dict[str, float | complex | tuple[float, int, int]]] = {
    1: {"bass": 4.3j, "strings": 4.3j},
    2: {"pulse": -23.2, "perc": 8.5j, "pluck": 4.3j},
    3: {"bass": -27.2, "strings": -21.2, "pluck": -22.2},
    4: {
        "pulse": (-34.7, 19, FACTS_BAR - 1),
        "bass": (-30.7, 19, FACTS_BAR - 1),
        "strings": (-29.7, 19, FACTS_BAR - 1),
        "pluck": (-31.7, 19, FACTS_BAR - 1),
    },
    5: {
        "pulse": 4.0j,
        "perc": 3.0j,
        "bass": -22.7,
        "strings": -25.7,
        "pluck": 3.4j,
    },
    6: {
        "pulse": 4.0j,
        "perc": 4.5j,
        "bass": -20.7,
        "strings": 2.5j,
        "pluck": 4.8j,
    },
    7: {
        "pulse": 4.0j,
        "perc": 4.5j,
        "bass": (-20.5, LANGUAGES_BAR, 80),
        "strings": (-16.3, LANGUAGES_BAR, 80),
        "pluck": (-19.5, LANGUAGES_BAR, 80),
    },
    8: {
        "pulse": 6.0j,
        "perc": 3.0j,
        "bass": (-18.0, 81, 84),
        "strings": (-13.8, 81, 84),
        "pluck": (-18.0, 81, 84),
    },
    9: {
        "pulse": (-33.7, 91, 102),
        "bass": (-35.7, 91, 102),
        "strings": (-27.7, 91, 102),
    },
    10: {"perc": 4.3j, "bass": -30.2, "strings": -24.2, "pluck": -23.2},
}
# The level (1.0 is full scale) that the tallest peaks of a stem are bent
# towards. Below half of that level the stem passes untouched.
SOFT_CEILING = {"perc": 0.62, "pluck": 0.56, "pulse": 0.55}
# Where a scene's trims take over (bar) and how long the move takes (seconds),
# for a scene that must not start its own levels on its first bar line.
TRIM_FROM: dict[int, tuple[int, float]] = {}

# How far the music's loudest three seconds must sit under a voice inside the
# band that speech needs (SPEECH_BAND), in LU. Two voices are people speaking
# Emirati Arabic over quiet music: the one word of scene 2 and the live take
# of scene 4. The film is about hearing them, so there the music gives the
# most room. Every other voice gets MARGIN_LU: the computer voices over the
# groove, and the speaker of the room in scene 7, where the picture asks the
# music to open wide around the voice. A voice cue of the film's cue sheet
# can carry a figure of its own as "under_lu".
MARGIN_LU = 20.0
MARGIN_BY_SCENE: dict[int, float] = {2: 26.0, 4: 26.0}
# When a voice speaks, in film seconds, and by how many loudness units the
# music must sit under it there. The film's cue sheet is the source: these
# are its times as they stood when this was written, and `read_cue_sheet`
# reads them again from the sheet itself.
VOICES: list[tuple[float, float, float, str]] = [
    (10.0, 10.8, MARGIN_BY_SCENE[2], "Scene 2: the one word again"),
    (44.791, 57.391, MARGIN_BY_SCENE[4], "Scene 4: the two voices of the live take"),
    (81.335, 83.935, MARGIN_LU, "Scene 5: the first line of the example story"),
    (102.0, 105.75, MARGIN_LU, "Scene 6: the first line of the example stall"),
    (120.41, 129.81, MARGIN_LU, "Scene 6: the card's own sound on a visitor's phone"),
    (133.154, 138.2, MARGIN_LU, "Scene 7: the speaker of the live room"),
]
# The floor under a voice. The film's review asks that the music never drops
# into a hole while someone speaks: in its own measure, the plain level of
# each second of the film, no lower than about -30 dB. So under a voice of a
# second or more, no second of the music is quieter than FLOOR_DB_RMS, as a
# plain level (RMS) over that second, here before mastering. The film's mix
# lifts this file by about 2 dB, which puts the floor near -29.5 there. The
# music holds it with its low end: below LOW_CORNER a voice carries little of
# what makes its words clear, so the dip spares that part of the music as far
# as the floor needs, and no further.
FLOOR_DB_RMS = -31.5
LOW_CORNER = 200.0
# A voice that is checked in the report but not dipped: the first voice of
# the film speaks into silence, and then over the low tone as it starts.
VOICES_BY_SCORE: list[tuple[float, float, str]] = [
    (2.0, 6.55, "Scene 1: the first voice, alone"),
]
# The level of a voice that the margins are counted against, in LUFS: a round
# figure for the voices in the film's mix before its master gain. The music
# file is used at its own level at that point. The real voices are measured
# against the music by the film's own mix check.
VOICE_LUFS = -17.0
# How far each stem dips under a voice at a depth of 1, in dB: (between the
# corners of SPEECH_BAND, the rest). The strings and the plucked string give
# way most, and most in the band that speech needs. The drums and the bass
# keep the pulse. The depth of each dip is not written down: it is found by
# measuring, as the smallest that leaves the margin asked for above. What
# lies below LOW_CORNER dips by the second figure times a share of the depth,
# which is also found by measuring: the largest share that keeps the floor.
DUCK_DB: dict[str, tuple[float, float]] = {
    "strings": (-16.0, -10.0),
    "pluck": (-16.0, -10.0),
    "perc": (-9.0, -7.0),
    "pulse": (-7.0, -6.0),
    "bass": (-12.0, -12.0),
}
# Drum hits that the picture needs and that fall just after a voice, or in a
# breath between two voices: (film second, how long in seconds, the share of
# the dip that the drums lose for it). Scene 7 opens with a hit at 2:10.0, a
# moment after the visitor's voice of scene 6 has ended, while the rest of
# the music is still coming back up; its opening lasts until the dip is over.
# At 2:18.0 the picture opens from one phone to the whole room, 0.15 s before
# the room's speaker ends a sentence. Where no voice speaks, the drums lose
# their whole dip for an opening. Where one does, they keep it, except below
# LOW_CORNER: the deep body of the hit lands and the words stay clear.
OPENINGS: list[tuple[float, float, float]] = [
    ((66 - 1) * 2.0, 1.0, 1.0),
    ((ROOM_BAR - 1) * 2.0, 0.4, 1.0),
]
# The dip takes DUCK_IN seconds and is complete DUCK_EARLY seconds before the
# voice starts. It holds until DUCK_HOLD seconds after the voice ends and takes
# DUCK_OUT seconds to come back. Voices less than DUCK_JOIN seconds apart are
# treated as one, so the music does not pump between them. DUCK_SPARE is a
# little extra depth in dB, so the margin still holds after mastering.
DUCK_IN, DUCK_EARLY, DUCK_HOLD, DUCK_OUT, DUCK_JOIN = 0.5, 0.05, 0.1, 1.0, 2.0
DUCK_SPARE = 2.0
# The held D and the low tone under the last picture, in dB against the pad
# of the quiet scenes and against the tone that opens the film, and how long
# the held D holds from the bar line where the mark opens (3:44.0).
END_PAD_DB, END_TONE_DB = -5.0, 0.0
END_HOLD = 12.5

# Chords as MIDI notes. D2 is 38, D3 is 50, D4 is 62.
BASS = {"Dm": 38, "Bb": 34, "F": 41, "C": 36, "D5": 38, "Bb9": 34, "Bb/D": 38}
LOW = {
    "Dm": (38, 45, 50),
    "Bb": (34, 46, 53),
    "F": (41, 48, 53),
    "C": (36, 48, 55),
    "D5": (38, 45, 50),
    "Bb9": (34, 46, 53),
    "Bb/D": (38, 46, 53),
}
MID = {
    "Dm": (57, 62, 65, 69),
    "Bb": (58, 62, 65, 69),
    "F": (57, 60, 65, 69),
    "C": (55, 60, 64, 67),
    "D5": (57, 62, 69),
    "Bb9": (58, 62, 65, 69, 72),
    "Bb/D": (58, 62, 65),
}
HIGH = {"Dm": (74, 81), "Bb": (74, 81), "F": (72, 81), "C": (76, 79), "Bb9": (77, 84)}
# The dark pad of the quiet scenes. Under a voice it sits between 110 and
# 350 Hz: low enough to stay out of the way of speech, high enough to be heard
# on a laptop. Where nobody speaks (scene 9 and the last picture) it opens:
# the same chord is also held an octave higher and the tone reaches 800 Hz,
# so a phone speaker, which plays little below 400 Hz, still has a pad to play.
PAD_CORNER = 340.0
PAD_OPEN_CORNER = 800.0
PAD_OPEN_OCTAVE_DB = 0.0
# The open pad is fuller, so the strings of scene 9 are trimmed further down
# to meet the same loudness. The air above the pad is lifted by as much, and
# so keeps the level it had over the dark pad.
OPEN_AIR_DB = 5.5
PAD = {
    "D5": (50, 57, 62),
    "Dm": (50, 57, 62, 65),
    "Bb/D": (50, 58, 65),
    "Bb": (46, 53, 58, 62),
    "F": (53, 57, 60),
    "C": (48, 55, 60, 64),
}
LOOP = ("Dm", "Bb", "F", "C")


def pad_voices(chord: str, open_up: bool = False) -> list[tuple[int, float, float]]:
    """The notes of the pad on a chord, each as (MIDI note, corner in Hz, dB).

    A note from D4 up is 3 dB softer, so the top of the chord does not lead.
    """
    corner = PAD_OPEN_CORNER if open_up else PAD_CORNER
    voices = [(midi, corner, -3.0 if midi >= 62 else 0.0) for midi in PAD[chord]]
    if open_up:
        voices += [(midi + 12, corner, PAD_OPEN_OCTAVE_DB) for midi in PAD[chord]]
    return voices


# The motif. Each bar is a list of (eighth note, length in eighths, MIDI note)
# with an optional grace note that is touched just before the main note.
THEME_A = [
    [(0, 3, 62), (3, 3, 69), (6, 2, 72)],
    [(0, 3, 69), (3, 1, 67), (4, 2, 65), (6, 2, 62, 63)],
    [(0, 3, 65), (3, 3, 69), (6, 2, 72)],
    [(0, 3, 74), (3, 1, 72), (4, 4, 67)],
]
THEME_B = [
    [(0, 3, 62), (3, 3, 69), (6, 2, 74)],
    [(0, 3, 74), (3, 1, 72), (4, 2, 70), (6, 2, 69)],
    [(0, 3, 69), (3, 3, 65), (6, 2, 67)],
    [(0, 3, 64), (3, 5, 62)],
]
# The lift in scene 6, over F, C, D minor, B flat.
THEME_LIFT = [
    [(0, 3, 69), (3, 3, 72), (6, 2, 77)],
    [(0, 3, 76), (3, 1, 74), (4, 2, 72), (6, 2, 67)],
    [(0, 3, 65), (3, 3, 69), (6, 2, 74)],
    [(0, 3, 74), (3, 1, 72), (4, 2, 70), (6, 2, 69)],
]
# Three bars that climb, used to lead into a new scene.
CLIMB = [
    [(0, 3, 62), (3, 3, 65), (6, 2, 69)],
    [(0, 3, 72), (3, 3, 67), (6, 2, 72)],
    [(0, 8, 74)],
]
BUILD = [
    [(0, 3, 74), (3, 3, 77), (6, 2, 81)],
    [(0, 3, 79), (3, 3, 76), (6, 2, 79)],
    [(0, 2, 72), (2, 2, 74), (4, 2, 76), (6, 2, 79)],
]
THEME_PEAK_END = [
    THEME_B[0],
    THEME_B[1],
    THEME_B[2],
    [(0, 3, 64), (3, 3, 67), (6, 2, 72)],
]
CADENCE = [[(0, 3, 69), (3, 1, 67), (4, 2, 65), (6, 2, 63)]]
# A short rising answer from the strings in the second half of a bar on C.
ANSWER = [[(4, 1, 72), (5, 1, 74), (6, 2, 76)]]
# The turn before the last hit of scene 8: up through B flat, then C.
TURN = [[(0, 3, 70), (3, 3, 74), (6, 2, 77)], [(0, 2, 76), (2, 2, 79)]]
# One calm bar on C, used in scene 10.
REST_ON_C = [[(0, 3, 64), (3, 5, 67)]]

# Hand drum patterns over one bar of sixteen steps: D is the low stroke in
# the middle of the skin, T the bright edge stroke, k a ghost stroke.
DRUM_LIGHT = [
    (0, "D", 0.9),
    (3, "k", 0.35),
    (6, "D", 0.7),
    (10, "k", 0.35),
    (12, "T", 0.75),
    (14, "k", 0.4),
]
DRUM_FULL = [
    (0, "D", 1.0),
    (2, "k", 0.3),
    (3, "k", 0.45),
    (6, "D", 0.8),
    (7, "k", 0.3),
    (8, "k", 0.4),
    (10, "T", 0.6),
    (12, "T", 0.85),
    (14, "k", 0.45),
    (15, "k", 0.3),
]
DRUM_DRIVE = [
    (0, "D", 1.0),
    (1, "k", 0.3),
    (2, "k", 0.4),
    (3, "T", 0.6),
    (4, "k", 0.35),
    (5, "k", 0.3),
    (6, "D", 0.85),
    (7, "k", 0.3),
    (8, "k", 0.45),
    (9, "k", 0.3),
    (10, "T", 0.65),
    (11, "k", 0.3),
    (12, "T", 0.9),
    (13, "k", 0.35),
    (14, "T", 0.6),
    (15, "k", 0.4),
]


def bars_left_in_scene_4() -> int:
    """How many bars of scene 4 follow the four bars of the returning motif."""
    return 38 - (FACTS_BAR + 3)


def chord_map() -> dict[int, str]:
    """The chord of every bar that has one."""
    if not 31 <= FACTS_BAR <= 35:
        raise ValueError("the motif returns in bars 31 to 35 of scene 4")
    if not (69 <= ROOM_BAR <= 71 and ROOM_BAR + 3 <= LANGUAGES_BAR <= 76):
        raise ValueError(
            "scene 7 needs its room in bars 69 to 71 and the languages by 76"
        )
    m: dict[int, str] = {}

    def held(first: int, last: int, chord: str) -> None:
        for b in range(first, last + 1):
            m[b] = chord

    def loop(first: int, last: int, chords: tuple[str, ...] = LOOP) -> None:
        for b in range(first, last + 1):
            m[b] = chords[(b - first) % len(chords)]

    held(5, 13, "D5")
    m[14] = "Bb9"
    loop(15, 18)
    # Scene 4: four slow chords under the voice, then the loop as the motif
    # returns with the first fact.
    held(19, 22, "D5")
    held(23, 26, "Bb/D")
    held(27, 30, "F")
    held(31, 38, "C")
    loop(FACTS_BAR, FACTS_BAR + 3)
    # The bars that are left before scene 5 go on through the loop and end
    # on C, which leads home to D minor.
    left = bars_left_in_scene_4()
    for bar, chord in enumerate((*LOOP[: left - 1], "C")[:left], FACTS_BAR + 4):
        m[bar] = chord
    # Scene 5: the motif's first two bars, three bars around the one sentence
    # of the story, the loop once for the motif and two bars for its answer.
    m[39], m[40], m[41], m[42], m[43] = "Dm", "Bb", "F", "Bb", "C"
    loop(44, 47)
    m[48], m[49] = "Dm", "C"
    # Scene 6: the loop twice, then the lift over F, C, D minor, B flat before
    # the visitor's voice, and the same four chords again under it.
    loop(50, 57)
    loop(58, 65, ("F", "C", "Dm", "Bb"))
    # Scene 7: held back while one voice speaks, wide from ROOM_BAR, the
    # motif from LANGUAGES_BAR and a build into scene 8.
    held(66, ROOM_BAR - 1, "Dm")
    if ROOM_BAR - 66 >= 4:
        m[ROOM_BAR - 2] = "Bb"
    m[ROOM_BAR - 1] = "C"
    loop(ROOM_BAR, min(ROOM_BAR + 3, LANGUAGES_BAR - 1))
    held(ROOM_BAR + 4, LANGUAGES_BAR - 1, "C")
    loop(LANGUAGES_BAR, LANGUAGES_BAR + 3)
    build = LANGUAGES_BAR + 4
    endings = {
        4: ("Dm", "Bb", "C", "C"),
        3: ("Bb", "C", "C"),
        2: ("Bb", "C"),
        1: ("C",),
    }
    for bar, chord in enumerate(endings[81 - build], build):
        m[bar] = chord
    # Scene 8: four bars of the loop, a turn, and the last hit on D in bar 86.
    loop(81, 84)
    m[85], m[86] = "Bb", "C"
    held(87, 92, "D5")
    held(93, 96, "Bb/D")
    held(97, 98, "F")
    held(99, 100, "C")
    held(101, 102, "D5")
    # Scene 10: three phrases of three bars, one for each line on screen.
    for b, chord in enumerate(("Dm", "Bb", "C", "F", "C", "Dm", "Bb", "C", "Bb"), 103):
        m[b] = chord
    held(112, 116, "D5")
    return m


CHORDS = chord_map()


def runs(first: int, last: int) -> list[tuple[int, int, str]]:
    """Bars first to last as (start bar, number of bars, chord) per held chord."""
    out: list[tuple[int, int, str]] = []
    for b in range(first, last + 1):
        chord = CHORDS[b]
        if out and out[-1][2] == chord and out[-1][0] + out[-1][1] == b:
            out[-1] = (out[-1][0], out[-1][1] + 1, chord)
        else:
            out.append((b, 1, chord))
    return out


class Stem:
    """One group of instruments: its dry sound and what it sends to the room."""

    def __init__(self) -> None:
        self.dry = np.zeros((TOTAL, 2))
        self.room = np.zeros((TOTAL, 2))
        self.echo = np.zeros((TOTAL, 2))
        self.starts: list[int] = []
        # The largest first or last sample of any sound placed here. A sound
        # that starts or stops away from zero would click.
        self.edge = 0.0

    def add(
        self,
        sound: np.ndarray,
        start: int,
        gain_db: float = 0.0,
        pos: float = 0.0,
        room: float = 0.0,
        echo: float = 0.0,
    ) -> None:
        if sound.ndim == 1:
            sound = pan(sound, pos)
        start = int(start)
        if start >= TOTAL or start < 0:
            return
        self.starts.append(start)
        end = min(TOTAL, start + len(sound))
        part = sound[: end - start] * db_to_lin(gain_db)
        whole = end - start == len(sound)
        last = float(np.max(np.abs(part[-1]))) if whole else 0.0
        self.edge = max(self.edge, float(np.max(np.abs(part[0]))), last)
        self.dry[start:end] += part
        if room:
            self.room[start:end] += part * room
        if echo:
            self.echo[start:end] += part * echo


class Score:
    def __init__(self) -> None:
        self.stems = {name: Stem() for name in STEMS}
        self.count = 0

    # Small helpers, one for each kind of line in the arrangement.

    def _vel(self, vel: float) -> float:
        """Hold velocities to steps of 0.05 so equal notes are rendered once."""
        return float(np.clip(round(vel * 20.0) / 20.0, 0.05, 1.0))

    def pluck_phrase(
        self,
        phrase: list[list[tuple]],
        first_bar: int,
        vel: float = 0.75,
        gain: float = 0.0,
        octave: int = 0,
        room: float = 0.22,
        echo: float = 0.3,
        pos: float = 0.08,
        tremolo: bool = False,
    ) -> None:
        """Play a phrase on the plucked string.

        With `tremolo`, each held note is plucked again on every sixteenth
        until the next note, the way a plectrum keeps a long note alive.
        """
        stem = self.stems["pluck"]
        for i, notes in enumerate(phrase):
            for j, note in enumerate(notes):
                where, length, midi = note[0], note[1], note[2] + octave
                start = at(first_bar + i) + where * EIGHTH
                v = self._vel(vel * (1.0 if j == 0 else 0.88))
                ring = min(3.2, length * EIGHTH / SR + 1.7)
                if tremolo:
                    for k in range(1, length * 2):
                        again = ins.pluck(
                            midi,
                            vel=self._vel(v * (0.6 if k % 2 else 0.7)),
                            dur=0.6,
                            mute=0.12,
                        )
                        stem.add(
                            again,
                            start + k * SIXTEENTH,
                            LEVEL["pluck"] + gain - 3.0,
                            pos,
                            room,
                            echo * 0.5,
                        )
                if len(note) > 3:
                    grace = ins.pluck(
                        note[3] + octave, vel=self._vel(v * 0.75), dur=0.09, mute=0.2
                    )
                    stem.add(
                        grace,
                        start - int(0.075 * SR),
                        LEVEL["pluck"] + gain - 2.0,
                        pos,
                        room,
                    )
                sound = ins.pluck(midi, vel=v, dur=ring)
                stem.add(sound, start, LEVEL["pluck"] + gain, pos, room, echo)
                self.count += 1

    def pluck_note(
        self,
        bar: int,
        eighth: float,
        midi: float,
        vel: float = 0.6,
        gain: float = 0.0,
        room: float = 0.3,
        echo: float = 0.4,
        grace: float | None = None,
        pos: float = 0.08,
        ring: float = 3.0,
        late: float = 0.0,
    ) -> None:
        stem = self.stems["pluck"]
        start = at(bar) + round(eighth * EIGHTH) + int(late * SR)
        if grace is not None:
            g = ins.pluck(grace, vel=self._vel(vel * 0.75), dur=0.09, mute=0.2)
            stem.add(g, start - int(0.075 * SR), LEVEL["pluck"] + gain - 2.0, pos, room)
        sound = ins.pluck(midi, vel=self._vel(vel), dur=ring)
        stem.add(sound, start, LEVEL["pluck"] + gain, pos, room, echo)
        self.count += 1

    def string_phrase(
        self,
        phrase: list[list[tuple]],
        first_bar: int,
        octave: int,
        vel: float,
        gain: float,
    ) -> None:
        stem = self.stems["strings"]
        for i, notes in enumerate(phrase):
            for note in notes:
                where, length, midi = note[0], note[1], note[2] + octave
                dur = length * EIGHTH / SR * 0.92
                sound = ins.strings(
                    midi, dur, vel=vel, bright=0.6, attack=0.07, release=0.32, voices=6,
                    width=0.45, centre=-0.3, seed=octave,
                )  # fmt: skip
                start = at(first_bar + i) + where * EIGHTH
                stem.add(sound, start, LEVEL["melody"] + gain, room=0.3)
                self.count += 1

    def chords(
        self,
        first: int,
        last: int,
        voicing: dict[str, tuple[int, ...]],
        level: str,
        gain: float = 0.0,
        vel: float = 0.7,
        bright: float = 0.4,
        attack: float = 0.34,
        release: float = 0.44,
        room: float = 0.3,
        width: float = 0.8,
        cut: float = 0.2,
    ) -> None:
        """Held string chords from bar `first` to `last`, one bow per chord.

        Each chord starts on its bar line and lets go a little before the
        next one, so the old chord fades as the new one grows and the level
        stays even across the change.
        """
        stem = self.stems["strings"]
        for bar, count, chord in runs(first, last):
            if chord not in voicing:
                continue
            dur = count * BAR / SR - cut
            for i, midi in enumerate(voicing[chord]):
                sound = ins.strings(
                    midi, dur, vel=vel, bright=bright, attack=attack, release=release,
                    voices=5, width=width, seed=i,
                )  # fmt: skip
                stem.add(sound, at(bar), LEVEL[level] + gain, room=room)
                self.count += 1

    def pads(
        self,
        first: int,
        last: int,
        gain: float = 0.0,
        lead: float = 0.0,
        open_up: bool = False,
    ) -> None:
        """A dark held pad under a quiet scene.

        With `lead`, the first chord starts to grow that many seconds before
        its bar line, so it rises through the tail of what came before. With
        `open_up`, for a scene where nobody speaks, the pad is the open one
        that a phone speaker can play (see PAD_OPEN_CORNER).
        """
        stem = self.stems["strings"]
        for bar, count, chord in runs(first, last):
            early = lead if bar == first else 0.0
            dur = count * BAR / SR + early
            for i, (midi, corner, level) in enumerate(pad_voices(chord, open_up)):
                sound = ins.pad(
                    midi,
                    dur,
                    vel=0.6,
                    corner=corner,
                    attack=1.2 + early,
                    release=2.2,
                    seed=i,
                )
                stem.add(
                    sound,
                    at(bar) - int(early * SR),
                    LEVEL["pad"] + gain + level,
                    room=0.25,
                )
                self.count += 1

    def bass_held(
        self, first: int, last: int, gain: float = 0.0, clear: float = 0.0
    ) -> None:
        """Held bass notes, one for each chord.

        Each note lets go just before the next and fades under it. With
        `clear`, the last note lets go that many seconds earlier, so that it
        has gone when a new scene starts on another note.
        """
        stem = self.stems["bass"]
        for bar, count, chord in runs(first, last):
            dur = count * BAR / SR - 0.05
            if bar + count - 1 == last:
                dur -= clear
            sound = ins.bass(
                BASS[chord], dur, vel=0.6, attack=0.25, release=0.5, drive=1.2
            )
            stem.add(sound, at(bar), LEVEL["bass"] + gain)
            self.count += 1

    def bass_groove(
        self,
        first: int,
        last: int,
        gain: float = 0.0,
        eighths: bool = False,
        until: int = 8,
    ) -> None:
        stem = self.stems["bass"]
        for bar in range(first, last + 1):
            root = BASS[CHORDS[bar]]
            if eighths:
                for e in range(8):
                    if bar == last and e >= until:
                        break
                    vel = 0.9 if e in (0, 3, 6) else 0.6
                    sound = ins.bass(root, 0.17, vel=vel)
                    stem.add(sound, at(bar) + e * EIGHTH, LEVEL["bass"] + gain)
            else:
                for s, length, vel in ((0, 5.0, 0.9), (6, 5.0, 0.8), (12, 3.2, 0.75)):
                    sound = ins.bass(root, length * SIXTEENTH / SR, vel=vel)
                    stem.add(sound, step(bar, s), LEVEL["bass"] + gain)
            self.count += 1

    def thumps(
        self,
        first: int,
        last: int,
        beats: tuple[float, ...],
        gain: float = 0.0,
        soft: bool = False,
    ) -> None:
        stem = self.stems["pulse"]
        level = LEVEL["thump_soft"] if soft else LEVEL["thump"]
        for bar in range(first, last + 1):
            for beat in beats:
                vel = 0.8 if beat == 1 else 0.7
                stem.add(ins.thump(vel, soft), at(bar, beat), level + gain)

    def mute_pulse(
        self,
        first: int,
        last: int,
        gain: float = 0.0,
        mute: float = 0.75,
        octave: int = 12,
        every: int = 1,
        until: int = 8,
        lead: float = 0.9,
    ) -> None:
        """The muted string that ticks along on the root of each chord.

        `lead` is how hard the first eighth of the bar is plucked. Where a
        drum has the first beat, the string leaves it room.
        """
        stem = self.stems["pulse"]
        accents = (lead, 0.45, 0.6, 0.45, 0.75, 0.45, 0.6, 0.5)
        for bar in range(first, last + 1):
            root = BASS[CHORDS[bar]] + octave
            for e in range(0, 8, every):
                if bar == last and e >= until:
                    break
                sound = ins.pluck(root, vel=accents[e], dur=0.45, mute=mute, course=0.0)
                stem.add(sound, at(bar) + e * EIGHTH, LEVEL["mute"] + gain, room=0.04)

    def drums(
        self,
        first: int,
        last: int,
        pattern: list[tuple],
        gain: float = 0.0,
        until: int = 16,
    ) -> None:
        stem = self.stems["perc"]
        for bar in range(first, last + 1):
            for s, kind, vel in pattern:
                if s >= until and bar == last:
                    continue
                self._stroke(stem, step(bar, s), kind, vel, gain, bar * 16 + s)

    def _stroke(
        self, stem: Stem, start: int, kind: str, vel: float, gain: float, n: int
    ) -> None:
        vel = self._vel(vel)
        if kind == "D":
            stem.add(ins.dum(vel, n % 3), start, LEVEL["dum"] + gain, 0.0, 0.1)
        elif kind == "T":
            stem.add(ins.tek(vel, n % 4), start, LEVEL["tek"] + gain, 0.22, 0.14)
        else:
            stem.add(ins.tek(vel, n % 4, True), start, LEVEL["ka"] + gain, -0.25, 0.14)

    def roll(
        self,
        bar: int,
        first: int = 0,
        last: int = 13,
        peak: float = 0.95,
        gain: float = 0.0,
    ) -> None:
        """A hand drum fill that grows through the bar."""
        stem = self.stems["perc"]
        steps = list(range(first, last + 1))
        for i, s in enumerate(steps):
            vel = 0.25 + (peak - 0.25) * ((i + 1) / len(steps)) ** 1.5
            kind = "D" if s in (0, 6, 12) else ("T" if s % 2 == 0 else "k")
            self._stroke(stem, step(bar, s), kind, vel, gain, bar * 16 + s)

    def shakers(
        self,
        first: int,
        last: int,
        sixteenths: bool,
        gain: float = 0.0,
        until: int = 16,
    ) -> None:
        stem = self.stems["perc"]
        for bar in range(first, last + 1):
            for s in range(0, 16, 1 if sixteenths else 2):
                if bar == last and s >= until:
                    break
                vel = (0.6, 0.3, 0.45, 0.3)[s % 4]
                stem.add(
                    ins.shaker(vel, s % 5),
                    step(bar, s),
                    LEVEL["shaker"] + gain,
                    0.35,
                    0.08,
                )

    def jingles(self, first: int, last: int, gain: float = 0.0) -> None:
        stem = self.stems["perc"]
        for bar in range(first, last + 1):
            for s in (2, 6, 10, 14):
                stem.add(
                    ins.jingle(0.6, s % 3),
                    step(bar, s),
                    LEVEL["jingle"] + gain,
                    -0.4,
                    0.12,
                )

    def claps(self, first: int, last: int, gain: float = 0.0) -> None:
        stem = self.stems["perc"]
        for bar in range(first, last + 1):
            for beat in (2, 4):
                stem.add(
                    ins.clap(0.6, (bar + beat) % 4),
                    at(bar, beat),
                    LEVEL["clap"] + gain,
                    room=0.25,
                )

    def hit(
        self, bar: int, beat: float, size: int, gain: float = 0.0, room: float = 0.12
    ) -> None:
        self.stems["perc"].add(
            ins.low_hit(size), at(bar, beat), LEVEL["hit"] + gain, 0.0, room
        )

    def rise(
        self, end_bar: int, bars: int, gain: float = 0.0, beat: float = 1.0
    ) -> None:
        """A riser that ends exactly on a beat of `end_bar`, beat 1 if not said."""
        sound = ins.riser(bars * BAR / SR, seed=end_bar)
        self.stems["perc"].add(
            sound, at(end_bar, beat) - len(sound), LEVEL["riser"] + gain, room=0.2
        )

    def skeleton(
        self, notes: list[tuple[int, float, int]], vel: float = 0.5, gain: float = -4.0
    ) -> None:
        """Single long notes of the motif, as (bar, eighth, MIDI note).

        This is what the plucked string plays while a voice speaks: the line
        stays alive but leaves the words alone.
        """
        for bar, eighth, midi in notes:
            self.pluck_note(bar, eighth, midi, vel=vel, gain=gain, echo=0.3, ring=2.4)

    def ring(
        self,
        bar: int,
        beat: float,
        notes: tuple[int, ...],
        gain: float = -12.0,
        dur: float = 2.6,
        mute: float = 0.0,
    ) -> None:
        """The thread ringing for a moment: a softly touched string, very quiet.

        Each note sounds with a fainter one an octave above it, like the
        resonance of a string that was touched and not plucked.
        """
        stem = self.stems["pluck"]
        start = at(bar, beat)
        for i, midi in enumerate(notes):
            side = -0.15 + 0.3 * i
            note = ins.pluck(midi, vel=0.35, dur=dur, mute=mute, bright=-0.4)
            stem.add(note, start, LEVEL["pluck"] + gain, side, 0.5)
            over = ins.pluck(midi + 12, vel=0.2, dur=dur * 0.7, mute=mute, bright=-0.4)
            stem.add(over, start, LEVEL["pluck"] + gain - 8.0, -side, 0.5)

    def ostinato(
        self,
        first: int,
        last: int,
        sixteenths: bool,
        gain: float = 0.0,
        until: int = 16,
    ) -> None:
        """Short bowed notes that drive the big scenes: root and fifth."""
        stem = self.stems["strings"]
        for bar in range(first, last + 1):
            root = BASS[CHORDS[bar]] + 12
            for s in range(0, 16, 1 if sixteenths else 2):
                if bar == last and s >= until:
                    break
                midi = root + (7 if s % 4 == 2 else 0) + (12 if s % 8 == 4 else 0)
                vel = (0.8, 0.45, 0.6, 0.45)[s % 4]
                sound = ins.strings(
                    midi,
                    0.085,
                    vel=vel,
                    bright=0.75,
                    attack=0.01,
                    release=0.11,
                    voices=4,
                    width=0.5,
                    centre=0.3,
                    vibrato=0.0,
                    seed=s % 4,
                )
                stem.add(sound, step(bar, s), LEVEL["ostinato"] + gain, room=0.18)

    # The eleven scenes.

    def scene_1_and_2(self) -> None:
        bass, pulse, strings = (
            self.stems["bass"],
            self.stems["pulse"],
            self.stems["strings"],
        )
        # Bars 1 and 2 hold nothing at all. From bar 3 a very low tone grows
        # out of the silence and becomes the floor of scene 2.
        n = at(14) - at(3)
        t = np.arange(n) / SR
        tone = np.sin(2.0 * np.pi * 73.416 * t)
        tone += 0.3 * np.sin(2.0 * np.pi * 146.83 * t + 1.0)
        tone += 0.12 * np.sin(2.0 * np.pi * 110.0 * t + 0.4)
        swell = np.minimum(1.0, t / 4.0) ** 2.2 * 0.5
        hold = 0.5 + 0.5 * np.clip((t - 4.0) / 18.0, 0.0, 1.0) ** 1.5
        env = np.where(t < 4.0, swell, hold)
        env[-int(0.03 * SR) :] *= np.linspace(1.0, 0.0, int(0.03 * SR))
        bass.add(tone * env, at(3), LEVEL["drone"])
        # 0:06 to 0:08, as the first voice ends: low strings lean into the bar
        # line and stop when the pulse lands on it.
        n = at(5) - at(4)
        lean = (np.arange(n) / n) ** 2.5
        for i, (midi, level) in enumerate(((50, 6.0), (57, 3.0), (62, 0.0))):
            low = ins.strings(
                midi,
                1.94,
                vel=0.6,
                bright=0.1,
                attack=0.01,
                release=0.06,
                voices=5,
                vibrato=0.3,
                seed=i,
            )[:n]
            strings.add(
                (low.T * lean[: len(low)]).T, at(4), LEVEL["low"] + level, room=0.2
            )
        # Scene 2: a dry, tight pulse on D. It tightens and brightens as the
        # bars go by. No melody yet. At 0:10.0 one word of the voice is heard
        # again: for those two beats the pulse steps back and nothing hits.
        accents = (0.9, 0.45, 0.6, 0.45, 0.75, 0.45, 0.6, 0.5)
        landings = (5, 7, 8, 9, 10, 11, 12)
        word = -9.0
        for bar in range(5, 14):
            grow = (bar - 5) / 8.0
            for e in range(8):
                under = word if (bar == 6 and e < 4) else 0.0
                mute = round(0.9 - 0.4 * grow, 2)
                # Where a low hit lands, the string leaves the first beat to it.
                vel = 0.6 if (e == 0 and bar in landings) else accents[e]
                note = ins.pluck(50, vel=vel, dur=0.45, mute=mute, course=0.0)
                level = LEVEL["mute"] + 5.0 + 2.0 * grow + under
                pulse.add(note, at(bar) + e * EIGHTH, level)
            for beat in (1, 3):
                if bar == 6 and beat == 1:
                    continue
                low = ins.pluck(38, vel=0.8, dur=0.5, mute=0.8, course=0.0)
                pulse.add(low, at(bar, beat), LEVEL["mute"] + 5.0)
            for beat in range(1, 5):
                under = word if (bar == 6 and beat < 3) else 0.0
                pulse.add(
                    ins.click(beat % 2, 0.8),
                    at(bar, beat),
                    LEVEL["click"] + 3.0 + 2.0 * grow + under,
                    0.15,
                )
                if bar >= 9:
                    off = ins.click((beat + 1) % 2, 0.5)
                    pulse.add(off, at(bar, beat + 0.5), LEVEL["click"] - 1.0, -0.15)
        self.thumps(5, 5, (1, 3), gain=-7.0)
        self.thumps(6, 6, (3,), gain=-7.0)
        self.thumps(7, 8, (1, 3), gain=-7.0)
        self.thumps(9, 12, (1, 2, 3, 4), gain=-7.0)
        self.thumps(13, 13, (1, 3), gain=-7.0)
        # Low hits on the landings of the picture: the two lines at 0:08, the
        # second word at 0:12, the split at 0:14, the two meanings at 0:16 and,
        # the biggest, the number at 0:22.0.
        self.hit(5, 1, 2, gain=-1.0)
        self.hit(7, 1, 2, gain=-2.0)
        self.hit(8, 1, 1, gain=-3.0)
        self.hit(9, 1, 2, gain=-3.0)
        self.hit(10, 1, 1, gain=-5.0)
        self.hit(11, 1, 1, gain=-5.0)
        self.hit(12, 1, 3)
        # 0:21.0 to 0:22.0: the count runs. A tick on every sixteenth note
        # grows towards the bar line where the number lands.
        for i, s16 in enumerate(range(8, 16)):
            tick = ins.click(i % 2, self._vel(0.5 + 0.06 * i))
            side = 0.3 if i % 2 else -0.3
            pulse.add(tick, step(11, s16), LEVEL["click"] - 6.0 + 0.9 * i, side)
        # The thread rings when it is touched. D for the word as it was said
        # (0:10), E flat, one step away, for the word as it was misheard
        # (0:12), both at once and cut short where the frame splits (0:14),
        # and an open D and A inside the gap (0:16).
        self.ring(6, 1, (62,))
        self.ring(7, 1, (63,))
        self.ring(8, 1, (62, 63), dur=0.5, mute=0.25)
        self.ring(9, 1, (62, 69), gain=-13.0)
        # A cold, thin pair of notes a semitone apart leans in from bar 9.
        for midi, level in ((74, -31.0), (75, -34.0)):
            cold = ins.strings(
                midi,
                9.4,
                vel=0.6,
                bright=0.15,
                attack=7.5,
                release=0.25,
                voices=4,
                vibrato=0.3,
            )
            strings.add(cold, at(9), level, room=0.2)
        # Bar 13: one bar of fill that pulls everything together.
        self.roll(13, 0, 13, peak=0.95, gain=-4.0)
        self.rise(14, 1, gain=1.0)

    def scene_3(self) -> None:
        strings, bass, pluck = (
            self.stems["strings"],
            self.stems["bass"],
            self.stems["pluck"],
        )
        # Bar 14 follows the picture. At 0:26.0 the pieces are pulled into one
        # thread: the rise has just ended and only one bowed D leans in. At
        # 0:26.75 (the second accent of the three, three, two pattern) the
        # ground opens and the first warm chord lands: a strummed B flat with
        # its ninth, which blooms while the mark opens from 0:27.0.
        for midi, level in ((62, -3.0), (74, -6.0)):
            pull = ins.strings(
                midi, 0.66, vel=0.7, bright=0.3, attack=0.62, release=0.3, voices=5
            )
            strings.add(pull, at(14), LEVEL["mid"] + level, room=0.3)
        land = step(14, 6)
        for i, midi in enumerate((46, 53, 58, 62, 65, 69)):
            note = ins.pluck(midi, vel=0.8, dur=3.2)
            pluck.add(
                note,
                land + i * int(0.017 * SR),
                LEVEL["pluck"] - 8.0,
                -0.2 + 0.08 * i,
                0.35,
                0.2,
            )
        for i, midi in enumerate(LOW["Bb9"] + MID["Bb9"] + HIGH["Bb9"]):
            level = LEVEL["mid"] + (1.0 if midi < 58 else 2.0 if midi < 74 else -3.0)
            chord = ins.strings(
                midi,
                1.15,
                vel=0.75,
                bright=0.5,
                attack=0.3,
                release=1.0,
                voices=5,
                seed=i,
            )
            strings.add(chord, land, level, room=0.4)
        bass.add(
            ins.bass(34, 1.15, vel=0.7, attack=0.02, release=0.4, drive=1.2),
            land,
            LEVEL["bass"],
        )
        self.hit(14, 2.5, 2, gain=-4.0, room=0.3)
        strings.add(
            ins.air(7.2, 0.5, attack=0.5, release=3.0),
            land,
            LEVEL["air"] + 3.0,
            room=0.3,
        )
        # Bars 15 to 18: the motif, heard for the first time.
        self.pluck_phrase(THEME_A, 15, vel=0.75, room=0.3, echo=0.35)
        self.chords(
            15, 18, MID, "mid", gain=1.0, bright=0.4, attack=0.4, release=1.2, cut=0.0
        )
        self.chords(
            15, 18, LOW, "low", gain=-1.0, bright=0.25, attack=0.5, release=1.2, cut=0.0
        )
        self.bass_held(15, 18)
        self.thumps(15, 18, (1,), gain=-4.0, soft=True)

    def scene_4(self) -> None:
        strings = self.stems["strings"]
        back = FACTS_BAR
        # Calm and sparse, to sit far under a speaking voice: a dark pad below
        # the range of speech, a soft slow pulse, and a few notes of the motif.
        # The held bass carries the floor under the voices: it lies below what
        # the words need, and the dip spares it as far as the floor asks.
        self.pads(19, back - 1)
        strings.add(
            ins.air((back - 19) * BAR / SR, 0.5, attack=4.0, release=3.0, seed=4),
            at(19),
            LEVEL["air"],
            room=0.3,
        )
        self.bass_held(19, back - 1, gain=-6.0)
        self.thumps(19, 38, (1, 3), soft=True)
        self.mute_pulse(19, back - 1, gain=-5.0, mute=0.8, every=4)
        fragments = [
            (20, 0, 62, None), (20, 3, 69, None),
            (24, 0, 69, None), (24, 3, 67, None), (24, 4, 65, None),
            (26, 6, 62, 63),
            (28, 0, 65, None), (28, 3, 69, None),
            (30, 6, 72, None),
            (32, 0, 74, None), (32, 3, 72, None), (32, 4, 67, None),
        ]  # fmt: skip
        for bar, eighth, midi, grace in fragments:
            if bar < back:
                self.pluck_note(bar, eighth, midi, vel=0.5, gain=-5.0, grace=grace)
        # The first fact lands: the motif returns in full, softly, over warm
        # strings, and grows into the groove of the next scene.
        self.pluck_phrase(THEME_A, back, vel=0.6, gain=-3.0, room=0.3, echo=0.4)
        self.chords(
            back, 38, MID, "mid", gain=0.0, bright=0.3, attack=0.5, release=1.2, cut=0.0
        )
        self.chords(
            back,
            38,
            LOW,
            "low",
            gain=0.0,
            bright=0.25,
            attack=0.6,
            release=1.2,
            cut=0.0,
        )
        self.bass_held(back, 38, gain=-4.0, clear=0.45)
        self.mute_pulse(back, 38, gain=-2.0, mute=0.8, every=2)
        self.shakers(37, 38, False, gain=-5.0)
        left = bars_left_in_scene_4()
        if left > 1:
            # More than one bar is left before the groove: the motif's answer
            # begins, as far as it fits.
            self.pluck_phrase(
                THEME_B[: left - 1], back + 4, vel=0.6, gain=-3.0, room=0.3, echo=0.4
            )
        if left >= 1:
            # The last bar before the groove: three notes that climb.
            for eighth, midi in ((0, 64), (3, 67), (6, 72)):
                self.pluck_note(38, eighth, midi, vel=0.6, gain=-3.0)
        self.rise(39, 1, gain=-7.0)

    def scene_5(self) -> None:
        # The groove starts: a light hand drum, and the motif states its first
        # two bars. The example story speaks one sentence (1:21.3 to 1:23.9):
        # the plucked string rings one long note into it and then leaves the
        # line to the thread pluck that lights up the heritage word. The dip
        # comes back up through bar 43, so the strings answer in its second
        # half, as the word page opens, and the motif waits for bar 44 to
        # play in full. Its answer follows with the low octave.
        self.thumps(39, 49, (1,), gain=-5.0)
        self.thumps(39, 49, (3,), gain=-1.0)
        self.drums(39, 48, DRUM_LIGHT)
        self.drums(49, 49, DRUM_LIGHT, until=8)
        self.roll(47, 12, 15, peak=0.6, gain=-4.0)
        self.roll(49, 8, 15, peak=0.8, gain=-2.0)
        self.shakers(39, 49, False)
        self.bass_groove(39, 49)
        self.mute_pulse(39, 49, gain=4.0, lead=0.5)
        self.chords(39, 49, MID, "mid", gain=-2.0, bright=0.3)
        self.chords(46, 49, LOW, "low", gain=-2.0, bright=0.25)
        self.pluck_phrase(THEME_A[:2], 39, vel=0.8)
        self.skeleton([(41, 0, 69)])
        self.string_phrase(ANSWER, 43, 0, 0.6, -3.0)
        self.pluck_phrase(THEME_A, 44, vel=0.75)
        answer = [THEME_B[0], THEME_B[3]]
        self.pluck_phrase(answer, 48, vel=0.8)
        self.pluck_phrase(answer, 48, vel=0.6, gain=-7.0, octave=-12, pos=-0.2)
        self.string_phrase(ANSWER, 49, 0, 0.6, -3.0)

    def scene_6(self) -> None:
        # Warm percussion and strings, a little more every four bars. The
        # stall's voice speaks once (1:42.0 to 1:45.8): the motif is stated
        # before it, steps back to single notes under it and returns after
        # it. The lift comes at bar 58 (1:54.0), as the poster comes out of
        # the printer, and lands as the visitor plays the card (2:00.4 to
        # 2:09.8). Under that voice the music steps back: the same four
        # chords, single long notes and no claps, until the rise into bar 66.
        self.thumps(50, 65, (1,), gain=-4.0)
        self.thumps(50, 65, (3,))
        self.drums(50, 64, DRUM_FULL)
        self.drums(65, 65, DRUM_FULL, until=8)
        self.roll(57, 12, 15, peak=0.6, gain=-4.0)
        self.roll(65, 8, 15, peak=0.9, gain=-1.0)
        self.shakers(50, 57, False)
        self.shakers(58, 60, True)
        self.shakers(61, 65, False)
        self.bass_groove(50, 65)
        self.mute_pulse(50, 65, gain=5.0, lead=0.5)
        self.chords(50, 65, MID, "mid", gain=0.0, bright=0.4)
        self.chords(54, 65, LOW, "low", gain=0.0, bright=0.3)
        self.chords(58, 60, HIGH, "high", gain=2.0, bright=0.55)
        self.pluck_phrase(THEME_A[:2], 50, vel=0.8)
        self.skeleton([(52, 0, 69), (53, 0, 67), (54, 4, 65), (55, 0, 62)])
        self.pluck_phrase(THEME_A[2:], 56, vel=0.8)
        self.string_phrase(ANSWER, 57, 0, 0.65, -2.0)
        # The lift's last note rings on into bar 61, where the voice begins.
        self.pluck_phrase(THEME_LIFT[:3], 58, vel=0.85, gain=1.0)
        self.pluck_phrase(THEME_LIFT[:3], 58, vel=0.6, gain=-6.0, octave=-12, pos=-0.2)
        self.claps(58, 60)
        self.hit(58, 1, 1, gain=-1.0)
        self.skeleton([(62, 0, 69), (63, 0, 67), (64, 0, 65), (65, 0, 62)])
        self.rise(66, 1, gain=-1.0)

    def scene_7(self) -> None:
        strings = self.stems["strings"]
        room, push = ROOM_BAR, LANGUAGES_BAR
        # 2:10: one voice, so the music holds back. One hit, then held
        # strings, a soft pulse and single notes.
        self.hit(66, 1, 2, gain=-1.0, room=0.3)
        self.chords(66, room - 1, MID, "mid", gain=-1.0, bright=0.3, attack=0.5)
        self.chords(66, room - 1, HIGH, "high", gain=-4.0, bright=0.3, attack=0.8)
        self.bass_held(66, room - 1)
        self.thumps(66, room - 1, (1, 3), soft=True)
        self.shakers(66, room - 1, False, gain=-4.0)
        self.mute_pulse(66, room - 1, gain=3.0, mute=0.8, every=2)
        waiting = {3: (62, 69, 67), 4: (62, 69, 65, 67), 5: (62, 69, 65, 65, 67)}
        self.skeleton([(66 + i, 0, midi) for i, midi in enumerate(waiting[room - 66])])
        self.roll(room - 1, 8, 15, peak=0.7, gain=-2.0)
        self.rise(room, 1, gain=0.0)
        # The room. The widest sound of the film opens with a hit as the
        # speaker's last word fades: full strings from the bottom to the top,
        # far out to the sides. The drums stay light and the plucked string
        # keeps to single notes, to leave somewhere to go for the phones.
        self.hit(room, 1, 3, gain=2.0, room=0.35)
        self.thumps(room, 80, (1,), gain=-4.0)
        self.thumps(room, 80, (3,))
        self.drums(room, push - 1, DRUM_LIGHT)
        self.shakers(room, push - 1, False)
        self.bass_groove(room, push + 3)
        self.mute_pulse(room, 80, gain=6.0, lead=0.5)
        self.chords(room, 79, LOW, "low", gain=2.0, bright=0.35, width=0.9)
        self.chords(room, 79, MID, "mid", gain=2.0, bright=0.5, width=0.9)
        self.chords(room, 79, HIGH, "high", gain=3.0, bright=0.6, width=0.95)
        strings.add(
            ins.air((81 - room) * BAR / SR - 2.0, 0.6, attack=1.0, release=3.0, seed=7),
            at(room),
            LEVEL["air"] + 4.0,
            room=0.3,
        )
        outline = (62, 69, 72, 74)
        self.skeleton(
            [(room + i, 0, midi) for i, midi in enumerate(outline[: push - room])]
        )
        for bar in range(room + 4, push):
            # More bars before the three phones: two notes that lean forward.
            self.skeleton([(bar, 0, 72), (bar, 4, 76)])
        if push - room > 4:
            self.rise(push, 1, gain=0.0)
        # The three phones arrive on beat 3, two beats before the motif, after
        # a short fill. A clap marks each language as it is named: on beat 4,
        # and on beats 2 and 4 of the motif's first bar. From the bar line a
        # fuller drum and jingles, and the strings take the motif.
        self.roll(push - 1, 4, 7, peak=0.7, gain=-3.0)
        self.hit(push - 1, 3, 2, gain=-1.0)
        self.drums(push, push + 3, DRUM_FULL)
        self.shakers(push, 80, True)
        self.jingles(push, 80)
        for bar, beat in ((push - 1, 4), (push, 2), (push, 4)):
            self.stems["perc"].add(
                ins.clap(0.6, beat % 4), at(bar, beat), LEVEL["clap"] + 1.0, room=0.25
            )
        self.ostinato(push, push + 3, False)
        self.string_phrase(THEME_A, push, 12, 0.8, 2.0)
        self.string_phrase(THEME_A, push, 0, 0.7, -2.0)
        self.pluck_phrase(THEME_A, push, vel=0.85, tremolo=True)
        self.pluck_phrase(THEME_A, push, vel=0.65, gain=-6.0, octave=-12, pos=-0.2)
        self.roll(push + 3, 12, 15, peak=0.8, gain=-2.0)
        # 2:31.0: the camera pulls back to the room's big screen on the wall.
        self.hit(76, 3, 1, gain=-3.0)
        # The build to the peak, to the end of bar 80. Beat 4 of bar 78
        # (2:35.5) is left to the poster that comes out of the thread, so the
        # drums roll only in bar 79.
        build = push + 4
        self.bass_groove(build, 80, eighths=True)
        self.chords(80, 80, LOW, "low", gain=3.0, bright=0.4, cut=0.26, release=0.2)
        self.chords(80, 80, MID, "mid", gain=3.0, bright=0.55, cut=0.26, release=0.2)
        if build == 77:
            self.string_phrase(THEME_B[:1], 77, 12, 0.8, 2.0)
            self.pluck_phrase(THEME_B[:1], 77, vel=0.85, tremolo=True)
        climb = BUILD if build <= 78 else [BUILD[0], BUILD[2]][build - 79 :]
        self.string_phrase(climb, 81 - len(climb), 0, 0.85, 3.0)
        self.pluck_phrase(climb, 81 - len(climb), vel=0.9, tremolo=True)
        self.ostinato(build, 80, True, gain=1.0, until=14)
        self.drums(build, 79, DRUM_DRIVE)
        if build <= 79:
            self.roll(79, 8, 15, peak=0.75, gain=-3.0)
        self.roll(80, 0, 13, peak=1.0)
        for beat, gain in ((1, -6.0), (2, -5.0), (3, -4.0), (4, -3.0)):
            self.hit(80, beat, 1, gain=gain)
        self.rise(81, 2, gain=3.0)

    def scene_8(self) -> None:
        strings, pluck, bass, perc = (
            self.stems["strings"],
            self.stems["pluck"],
            self.stems["bass"],
            self.stems["perc"],
        )
        # The peak, 2:40 to 2:48: full energy, with a low hit on beats 1 and 3
        # of every bar, one for each screen that snaps in.
        for bar in range(81, 85):
            big = bar == 81
            self.hit(bar, 1, 3 if big else 2, gain=3.0 if big else 1.5)
            self.hit(bar, 3, 2, gain=0.5)
        self.thumps(81, 84, (2, 4))
        # The low hit is the first beat of these bars, so the drum leaves its
        # own low stroke out there.
        self.drums(81, 84, DRUM_DRIVE[1:], gain=1.0)
        self.drums(85, 85, DRUM_DRIVE, gain=1.0)
        self.shakers(81, 86, True, gain=1.0, until=8)
        self.jingles(81, 85, gain=1.0)
        self.claps(81, 85, gain=1.0)
        self.bass_groove(81, 86, gain=1.0, eighths=True, until=4)
        self.mute_pulse(81, 86, gain=3.0, mute=0.6, until=4, lead=0.5)
        self.chords(81, 85, LOW, "low", gain=3.0, bright=0.45, width=0.9)
        self.chords(81, 85, MID, "mid", gain=3.0, bright=0.6, width=0.9)
        self.chords(81, 85, HIGH, "high", gain=4.0, bright=0.7, width=0.95)
        self.ostinato(81, 86, True, gain=2.0, until=8)
        self.string_phrase(THEME_A, 81, 12, 0.85, 3.0)
        self.string_phrase(THEME_A, 81, 0, 0.75, -1.0)
        self.pluck_phrase(THEME_A, 81, vel=0.9, gain=1.0, tremolo=True)
        self.pluck_phrase(THEME_A, 81, vel=0.7, gain=-5.0, octave=-12, pos=-0.2)
        # 2:48: the turn, as the wall of pills leaves. The low hits lift, so
        # the taps on the app's language switch have air. The line climbs
        # through B flat and C.
        self.string_phrase(TURN, 85, 12, 0.9, 3.0)
        self.string_phrase(TURN, 85, 0, 0.75, -1.0)
        self.pluck_phrase(TURN, 85, vel=0.9, gain=1.0, tremolo=True)
        for name, gain, bright in (("low", 3.0, 0.45), ("mid", 3.0, 0.6)):
            voicing = LOW if name == "low" else MID
            self.chords(
                86, 86, voicing, name, gain=gain, bright=bright, cut=1.1, release=0.15
            )
        self.roll(86, 0, 7, peak=1.0, gain=1.0)
        self.rise(86, 1, gain=2.0, beat=3)
        # 2:51.0: the last big hit, on D, with a long tail that is gone by 2:56.
        land = at(86, 3)
        self.hit(86, 3, 3, gain=4.0, room=0.5)
        perc.add(ins.dum(1.0, 0), land, LEVEL["dum"] - 1.0, 0.0, 0.4)
        perc.add(ins.clap(0.6, 0), land, LEVEL["clap"] + 1.0, room=0.5)
        for i, midi in enumerate((38, 50, 57, 62, 69, 74)):
            stab = ins.strings(
                midi,
                0.7,
                vel=0.85,
                bright=0.55,
                attack=0.012,
                release=3.4,
                voices=5,
                seed=i,
            )
            strings.add(stab, land, LEVEL["mid"] + 3.0, room=0.6)
        for i, midi in enumerate((50, 57, 62, 69)):
            note = ins.pluck(midi, vel=0.85, dur=3.2)
            pluck.add(
                note,
                land + i * int(0.012 * SR),
                LEVEL["pluck"] - 3.0,
                -0.15 + 0.1 * i,
                0.5,
                0.3,
            )
        bass.add(
            ins.bass(38, 1.0, vel=0.8, attack=0.01, release=2.4, drive=1.2),
            land,
            LEVEL["bass"] + 1.0,
        )

    def scene_9(self) -> None:
        strings = self.stems["strings"]
        # Only a pad and a slow pulse, so the numbers can breathe. The low
        # hits of the chart are the director's to place. The pad starts to
        # grow two seconds before the scene, through the tail of the last hit,
        # so the music never stops between the two.
        self.pads(89, 102, gain=-1.0, lead=2.0, open_up=True)
        strings.add(
            ins.air(26.0, 0.5, attack=5.0, release=3.0, seed=9),
            at(89),
            LEVEL["air"] + OPEN_AIR_DB,
            room=0.3,
        )
        self.bass_held(89, 102, gain=-6.0)
        self.thumps(91, 102, (1, 3), soft=True)
        self.mute_pulse(91, 102, gain=-6.0, mute=0.8, every=4)

    def scene_10(self) -> None:
        # Three lines on screen, six seconds each, and so three phrases of
        # three bars. Each starts with a soft swell. The motif once more, warm
        # and simple, over low strings.
        for name, gain in (("low", 2.0), ("mid", -2.0)):
            self.chords(
                103,
                111,
                LOW if name == "low" else MID,
                name,
                gain=gain,
                bright=0.25,
                attack=0.6,
                release=1.4,
                cut=0.0,
            )
        self.bass_held(103, 111, gain=-2.0)
        self.thumps(103, 111, (1,), gain=-2.0, soft=True)
        for bar in (103, 106, 109):
            self.hit(bar, 1, 1, gain=-6.0, room=0.5)
        self.pluck_phrase(THEME_A[:2] + THEME_A[3:], 103, vel=0.7, room=0.3, echo=0.35)
        self.pluck_phrase(THEME_LIFT[:3], 106, vel=0.7, room=0.3, echo=0.35)
        self.pluck_phrase(THEME_LIFT[3:], 109, vel=0.7, room=0.3, echo=0.35)
        self.pluck_phrase(REST_ON_C, 110, vel=0.65, room=0.3, echo=0.35)
        self.pluck_phrase(CADENCE, 111, vel=0.65, room=0.32, echo=0.3)

    def scene_11(self) -> None:
        strings, pluck = self.stems["strings"], self.stems["pluck"]
        # The music falls away from bar 112, while the thread rises. The phrase
        # lands on D (3:42.0), and an open D and A is strummed softly as the
        # mark opens on the bar line (3:44.0).
        for i, midi in enumerate((38, 45, 50, 57)):
            last = ins.strings(
                midi,
                2.0,
                vel=0.6,
                bright=0.2,
                attack=0.5,
                release=6.0,
                voices=5,
                seed=i,
            )
            strings.add(last, at(112), LEVEL["low"] + 1.0, room=0.35)
        self.stems["bass"].add(
            ins.bass(38, 2.0, vel=0.5, attack=0.3, release=4.0, drive=1.1),
            at(112),
            LEVEL["bass"] - 3.0,
        )
        self.pluck_note(112, 0, 62, vel=0.65, gain=0.0, room=0.35, echo=0.25)
        self.pluck_note(112, 0, 50, vel=0.55, gain=-3.0, room=0.35, echo=0.0, pos=-0.1)
        for i, midi in enumerate((50, 57, 62, 69)):
            note = ins.pluck(midi, vel=0.5, dur=3.2)
            pluck.add(
                note,
                at(113) + i * int(0.017 * SR),
                LEVEL["pluck"] - 5.0,
                -0.15 + 0.1 * i,
                0.4,
                0.15,
            )
        # The card then stands still for its code, from 3:47.3 to the fold
        # at 3:57.6, and the music carries it: three soft plucks two seconds
        # apart over the held D.
        self.pluck_note(116, 0, 50, vel=0.5, gain=-1.0, room=0.35, echo=0.0)
        self.pluck_note(117, 0, 57, vel=0.45, gain=-4.0, room=0.35, echo=0.2, pos=0.15)
        self.pluck_note(118, 0, 62, vel=0.45, gain=-5.0, room=0.4, echo=0.25, pos=-0.1)
        # From 3:44.0 to the fold: a held D, low and an octave higher, and
        # under it the low tone that opened the film. They start to let go at
        # 3:55.5 and fade with the fold, and from 3:58.0 the file is silent,
        # so the film ends as it began.
        for i, (midi, corner, level) in enumerate(pad_voices("D5", open_up=True)):
            held = ins.pad(
                midi,
                END_HOLD,
                vel=0.6,
                corner=corner,
                attack=3.0,
                release=2.5,
                seed=20 + i,
            )
            strings.add(held, at(113), LEVEL["pad"] + END_PAD_DB + level, room=0.25)
        n = at(120) - at(113)
        t = np.arange(n) / SR
        tone = np.sin(2.0 * np.pi * 73.416 * t)
        tone += 0.3 * np.sin(2.0 * np.pi * 146.83 * t + 1.0)
        tone += 0.12 * np.sin(2.0 * np.pi * 110.0 * t + 0.4)
        env = np.minimum(1.0, t / 4.0) ** 2 * (
            0.5 + 0.5 * np.cos(np.pi * np.clip((t - 11.5) / 2.5, 0.0, 1.0))
        )
        self.stems["bass"].add(tone * env, at(113), LEVEL["drone"] + END_TONE_DB)

    def starts(self) -> dict[str, list[int]]:
        """The first sample of every event, by stem, for the grid check."""
        return {name: sorted(stem.starts) for name, stem in self.stems.items()}

    def write(self) -> None:
        self.scene_1_and_2()
        self.scene_3()
        self.scene_4()
        self.scene_5()
        self.scene_6()
        self.scene_7()
        self.scene_8()
        self.scene_9()
        self.scene_10()
        self.scene_11()


def stem_trims(stems: dict[str, np.ndarray]) -> tuple[dict[str, np.ndarray], dict]:
    """One gain curve for each stem that meets the loudness targets."""
    curves = {name: np.ones(TOTAL) for name in STEMS}
    table: dict[str, dict[str, float]] = {}
    current = {name: 0.0 for name in STEMS}
    for scene, (first, last) in SCENES.items():
        wanted = TARGET.get(scene, {})
        table[str(scene)] = {}
        for name in STEMS:
            previous = current[name]
            if name in wanted and isinstance(wanted[name], complex):
                current[name] = float(wanted[name].imag)
            elif name in wanted:
                spec = wanted[name]
                goal, a, b = spec if isinstance(spec, tuple) else (spec, first, last)
                measured = loudness_of(stems[name][at(a) : at(b + 1)])
                if measured > -90.0:
                    current[name] = float(np.clip(goal - measured, -30.0, 18.0))
            value = current[name]
            table[str(scene)][name] = round(value, 2)
            # A stem moves to its new level in the last moments before the
            # bar line. The stems that hold long notes always take half a
            # second, so a note that rings across the line never jumps. The
            # drums and the pulse take that long only for a large step down:
            # a fill at the end of a scene keeps its own level.
            held = name in ("bass", "strings", "pluck") and abs(value - previous) >= 1.0
            slow = held or value < previous - 3.0
            bar, ramp_s = TRIM_FROM.get(scene, (first, 0.5 if slow else 0.04))
            start = at(bar)
            curves[name][start:] = db_to_lin(value)
            ramp = int(ramp_s * SR)
            if value != previous and start >= ramp:
                lo, hi = db_to_lin(previous), db_to_lin(value)
                move = 0.5 - 0.5 * np.cos(np.pi * np.arange(ramp) / ramp)
                curves[name][start - ramp : start] = lo + (hi - lo) * move
    return curves, table


def duck_curve() -> np.ndarray:
    """A small dip in the strings and the bass each time the low drum lands.

    It leaves room for the hit and gives the groove a gentle breath. The dip
    is at most 2.5 dB, starts 8 ms before the hit and is over 0.22 s later.
    """
    gain = np.ones(TOTAL)
    lead, tail = int(0.008 * SR), int(0.22 * SR)
    down = 0.5 + 0.5 * np.cos(np.pi * np.arange(lead) / lead)
    up = 0.5 - 0.5 * np.cos(np.pi * np.arange(tail) / tail)
    depth_by_scene = {5: 1.0, 6: 1.5, 7: 2.0, 8: 2.5}
    for scene, depth in depth_by_scene.items():
        first, last = SCENES[scene]
        for bar in range(first, last + 1):
            for s16, share in ((0, 1.0), (6, 0.6), (8, 1.0)):
                floor = db_to_lin(-depth * share)
                start = step(bar, s16)
                gain[start - lead : start] = np.minimum(
                    gain[start - lead : start], floor + (1.0 - floor) * down
                )
                gain[start : start + tail] = np.minimum(
                    gain[start : start + tail], floor + (1.0 - floor) * up
                )
    return gain


def scene_at(second: float) -> int:
    """The number of the scene that is on screen at a film second."""
    for number, (first, last) in SCENES.items():
        if (first - 1) * BAR / SR <= second < last * BAR / SR:
            return number
    return max(SCENES)


def read_cue_sheet(path: str | Path) -> tuple[list[tuple], list[tuple]]:
    """The voices of the film's cue sheet, in the form of VOICES and VOICES_BY_SCORE.

    A voice cue of the sheet has `"voice": true`, the film second `at` at
    which its file starts, and the part of the file that is played, `from`
    and `to`. A voice in scene 1 is left to the score. Every other voice gets
    the margin of its scene, or its own if the cue carries `"under_lu"`.
    """
    sheet = json.loads(Path(path).read_text(encoding="utf-8"))
    dipped, by_score = [], []
    for cue in sheet["cues"]:
        if not cue.get("voice"):
            continue
        if "to" not in cue:
            raise ValueError(f"the voice cue at {cue.get('at')} s has no length")
        start = float(cue["at"])
        stop = start + float(cue["to"]) - float(cue.get("from", 0.0))
        scene = scene_at(start)
        label = str(cue.get("note") or f"the voice at {start:.2f} s")
        if not label.lower().startswith("scene"):
            label = f"Scene {scene}: {label}"
        if scene == 1:
            by_score.append((round(start, 3), round(stop, 3), label))
            continue
        margin = float(cue.get("under_lu", MARGIN_BY_SCENE.get(scene, MARGIN_LU)))
        dipped.append((round(start, 3), round(stop, 3), margin, label))
    return sorted(dipped), sorted(by_score)


def use_cue_sheet(path: str | Path) -> None:
    """Take the voice times from the film's cue sheet for the next build."""
    global VOICES, VOICES_BY_SCORE
    VOICES, VOICES_BY_SCORE = read_cue_sheet(path)


def openings(low: bool = False) -> np.ndarray:
    """The share of the dip that the drums keep at each sample: 1 nearly always.

    Around each moment in OPENINGS it falls for a moment, so one hit that the
    picture needs is heard in a breath between two voices. If a voice is
    speaking at that moment, the opening is left out and the hit stays under
    the voice. With `low`, for the part of the drums below LOW_CORNER, every
    opening is kept, whether a voice speaks or not.
    """
    keep = np.ones(TOTAL)
    for second, length, share in OPENINGS:
        speaking = any(
            start - 0.05 < second < stop + 0.05 for start, stop, _, _ in VOICES
        )
        if speaking and not low:
            continue
        start = int(second * SR)
        before, hold = int(0.06 * SR), int(min(0.25, 0.6 * length) * SR)
        after = int(length * SR) - hold
        keep[start - before : start] = 1.0 - share * (
            0.5 - 0.5 * np.cos(np.pi * (np.arange(before) + 1) / before)
        )
        keep[start : start + hold] = 1.0 - share
        keep[start + hold : start + hold + after] = 1.0 - share * (
            0.5 + 0.5 * np.cos(np.pi * (np.arange(after) + 1) / after)
        )
    return keep


def section_lines() -> list[float]:
    """The film seconds at which the score changes its size."""
    bars = {first for first, _ in SCENES.values()}
    bars |= {FACTS_BAR, ROOM_BAR, LANGUAGES_BAR, LANGUAGES_BAR + 4}
    return sorted((bar - 1) * BAR / SR for bar in bars)


def voice_pieces() -> list[tuple[float, float, int]]:
    """Each voice, cut where the score changes its size.

    One depth for a whole voice would be set by its loudest moment and would
    hold the rest of the music lower than it needs to be. So a voice that
    runs across a section line is cut there, and each piece finds its own
    depth. A piece is (start, stop, the number of its voice). No cut is made
    within one second of the start or the end of a voice.
    """
    pieces: list[tuple[float, float, int]] = []
    for i, (start, stop, _, _) in enumerate(VOICES):
        cuts = [x for x in section_lines() if start + 1.0 <= x <= stop - 1.0]
        pieces += [(a, b, i) for a, b in pairwise([start, *cuts, stop])]
    return pieces


def voice_curve(
    pieces: list[tuple[float, float, int]], depths: list[float]
) -> np.ndarray:
    """How far the music has given way to a voice at each sample."""
    curve = np.zeros(TOTAL)
    attack, release = int(DUCK_IN * SR), int(DUCK_OUT * SR)
    down = 0.5 - 0.5 * np.cos(np.pi * (np.arange(attack) + 1) / attack)
    up = 0.5 + 0.5 * np.cos(np.pi * (np.arange(release) + 1) / release)
    order = sorted(zip(pieces, depths, strict=True))
    for (start, stop, _), depth in order:
        a = round((start - DUCK_EARLY) * SR)
        b = round((stop + DUCK_HOLD) * SR)
        curve[a:b] = np.maximum(curve[a:b], depth)
        curve[a - attack : a] = np.maximum(curve[a - attack : a], depth * down)
        curve[b : b + release] = np.maximum(curve[b : b + release], depth * up)
    for (before, depth_before), (after, depth_after) in pairwise(order):
        if 0.0 < after[0] - before[1] < DUCK_JOIN:
            a, b = int(before[1] * SR), int(after[0] * SR)
            curve[a:b] = np.maximum(curve[a:b], min(depth_before, depth_after))
    return curve


def _dipped(
    stems: dict[str, np.ndarray],
    lows: dict[str, np.ndarray],
    a: int,
    b: int,
    curve: np.ndarray | float,
    low_curve: np.ndarray | float,
    keep: np.ndarray,
    keep_low: np.ndarray,
) -> np.ndarray:
    """Samples a to b of the mix with the dip of the two curves applied on trial."""
    mix = np.zeros((b - a, 2))
    for name in STEMS:
        depth, low_depth = curve, low_curve
        if name == "perc":
            depth, low_depth = curve * keep, low_curve * keep_low
        band_db, rest_db = DUCK_DB[name]
        mix += under_voice(
            stems[name][a:b], depth, band_db, rest_db, low_depth, lows[name][a:b]
        )
    return mix


def voice_depths(
    stems: dict[str, np.ndarray],
) -> tuple[list[float], list[float], list[dict]]:
    """How deep the dip under each piece of each voice must be, by measuring.

    For each piece the five stems are dipped on trial, added up and measured
    in the band that speech needs: the loudest three seconds of music while
    the voice speaks. The depth is the smallest that leaves the margin asked
    for in VOICES, with the low end dipping as far as the rest. Then every
    voice is measured once more as a whole, with the dip as it will really
    move, and made a little deeper if a stretch across two pieces is still
    too loud. Each piece then finds the share of its depth that the low end
    follows: the largest that keeps every second of music under the voice at
    FLOOR_DB_RMS or above. The two steps take turns until both hold. Returns
    the depth and the share of every piece and one row per voice for the
    report.
    """
    lead, tail = SR // 2, SR // 2
    keep, keep_low = openings(), openings(low=True)
    lows = {name: low_part(stems[name]) for name in STEMS}
    pieces = voice_pieces()

    def span(start: float, stop: float) -> tuple[int, int, int]:
        """The samples of a trial: half a second either side of the voice."""
        a, b = int(start * SR), int(stop * SR)
        return a - lead, min(b + tail, TOTAL), b - a

    def in_band(start: float, stop: float, curve, low_curve) -> float:
        a, b, n = span(start, stop)
        parts = [c if isinstance(c, float) else c[a:b] for c in (curve, low_curve)]
        mix = _dipped(stems, lows, a, b, *parts, keep[a:b], keep_low[a:b])
        return loudest_stretch_lufs(speech_band(mix), lead, lead + n)

    depths: list[float] = []
    for start, stop, i in pieces:
        wanted = VOICE_LUFS - VOICES[i][2] - DUCK_SPARE

        def loudest(depth: float, start: float = start, stop: float = stop) -> float:
            return in_band(start, stop, depth, depth)

        low, high = 0.0, 3.0
        if loudest(0.0) <= wanted:
            high = 0.0
        else:
            for _ in range(12):
                middle = 0.5 * (low + high)
                if loudest(middle) > wanted:
                    low = middle
                else:
                    high = middle
        depths.append(round(high, 3))

    def low_curve(depths: list[float], shares: list[float]) -> np.ndarray:
        return voice_curve(pieces, [d * s for d, s in zip(depths, shares, strict=True)])

    def over_by(depths: list[float], shares: list[float]) -> list[float]:
        """How far the music of each voice is still too loud in the band, in LU."""
        curve, lowered = voice_curve(pieces, depths), low_curve(depths, shares)
        return [
            in_band(start, stop, curve, lowered) - (VOICE_LUFS - margin - DUCK_SPARE)
            for start, stop, margin, _ in VOICES
        ]

    def settle(depths: list[float], shares: list[float]) -> list[float]:
        """Each voice measured as a whole, with the dip as it will really move."""
        for _ in range(6):
            over = over_by(depths, shares)
            if max(over, default=0.0) <= 0.05:
                break
            for k, piece in enumerate(pieces):
                if over[piece[2]] > 0.05:
                    depths[k] = round(depths[k] + over[piece[2]] / 9.0, 3)
        return depths

    def quietest(
        start: float, stop: float, curve: np.ndarray, low: np.ndarray
    ) -> float | None:
        a, b, n = span(start, stop)
        mix = _dipped(stems, lows, a, b, curve[a:b], low[a:b], keep[a:b], keep_low[a:b])
        return quietest_second_db(mix, lead, lead + n)[0]

    def holds(level: float | None) -> bool:
        return level is None or level >= FLOOR_DB_RMS

    def find_shares(depths: list[float]) -> list[float]:
        """The largest share of each depth that the low end can follow."""
        curve = voice_curve(pieces, depths)
        shares = [1.0] * len(pieces)
        for k, (start, stop, _) in enumerate(pieces):

            def level(
                share: float, k: int = k, start: float = start, stop: float = stop
            ):
                trial = [*shares[:k], share, *shares[k + 1 :]]
                return quietest(start, stop, curve, low_curve(depths, trial))

            if holds(level(1.0)):
                continue
            if not holds(level(0.0)):
                shares[k] = 0.0
                continue
            low, high = 0.0, 1.0
            for _ in range(12):
                middle = 0.5 * (low + high)
                if holds(level(middle)):
                    low = middle
                else:
                    high = middle
            shares[k] = round(low, 3)
        # Where two pieces meet, a second can still fall under the floor.
        for _ in range(6):
            settled = True
            lowered = low_curve(depths, shares)
            for i, (start, stop, _, _) in enumerate(VOICES):
                if holds(quietest(start, stop, curve, lowered)):
                    continue
                mine = [k for k, piece in enumerate(pieces) if piece[2] == i]
                if all(shares[k] == 0.0 for k in mine):
                    continue
                settled = False
                for k in mine:
                    shares[k] = round(shares[k] * 0.9, 3)
            if settled:
                break
        return shares

    # The low end that is spared changes what the band measures a little,
    # both ways: some of it reaches into the band, and near LOW_CORNER part
    # of it cancels. So the depths are settled again with the shares found,
    # and the shares found again for the depths, until both hold.
    shares = [1.0] * len(pieces)
    for _ in range(3):
        depths = settle(depths, shares)
        shares = find_shares(depths)
        if max(over_by(depths, shares), default=0.0) <= 0.05:
            break
    else:
        # The margin comes first: the report says if a second missed the floor.
        depths = settle(depths, shares)
    curve, lowered = voice_curve(pieces, depths), low_curve(depths, shares)
    rows = []
    for i, (start, stop, margin, label) in enumerate(VOICES):
        floor = quietest(start, stop, curve, lowered)
        rows.append(
            {
                "from_seconds": start,
                "to_seconds": stop,
                "voice": label,
                "margin_asked_lu": margin,
                "pieces": [
                    {
                        "from_seconds": a,
                        "to_seconds": b,
                        "depth": depth,
                        "share_of_the_low_end": share,
                    }
                    for (a, b, k), depth, share in zip(
                        pieces, depths, shares, strict=True
                    )
                    if k == i
                ],
                "loudest_3_s_in_the_speech_band_before_the_dip_lufs": round(
                    in_band(start, stop, 0.0, 0.0), 1
                ),
                "loudest_3_s_in_the_speech_band_with_the_dip_lufs": round(
                    in_band(start, stop, curve, lowered), 1
                ),
                "quietest_second_with_the_dip_db_rms": (
                    None if floor is None else round(floor, 1)
                ),
            }
        )
    return depths, shares, rows


def low_part(x: np.ndarray) -> np.ndarray:
    """What lies below LOW_CORNER, taken out with a causal fourth order filter."""
    return lowpass(x, LOW_CORNER, 4)


def under_voice(
    x: np.ndarray,
    curve: np.ndarray | float,
    band_db: float,
    rest_db: float,
    low_curve: np.ndarray | float | None = None,
    low: np.ndarray | None = None,
) -> np.ndarray:
    """Dip a stem while a voice speaks, most between the corners of SPEECH_BAND.

    The stem is taken apart into three: what lies below LOW_CORNER, the
    speech band of what is left, and the rest. The speech band dips by
    `band_db` times `curve`, the rest by `rest_db` times `curve` and the low
    part by `rest_db` times `low_curve`, which is `curve` itself if it is not
    given. `low` is the low part, if it was taken out before. The filters are
    causal, so nothing rings before a note, and where both curves are zero
    the stem comes back exactly as it went in.
    """
    low = low_part(x) if low is None else low
    low_curve = curve if low_curve is None else low_curve
    band = lowpass(highpass(x - low, SPEECH_BAND[0], 1), SPEECH_BAND[1], 1)
    rest_gain = 10.0 ** (rest_db * np.asarray(curve) / 20.0)
    band_gain = 10.0 ** (band_db * np.asarray(curve) / 20.0)
    low_gain = 10.0 ** (rest_db * np.asarray(low_curve) / 20.0)
    return (
        (x.T * rest_gain).T
        + (band.T * (band_gain - rest_gain)).T
        + (low.T * (low_gain - rest_gain)).T
    )


def build(verbose: bool = True) -> tuple[dict[str, np.ndarray], dict]:
    """Write the score and return the five finished stems, before mastering."""
    score = Score()
    score.write()
    hall = reverb_ir(t60=2.4, seed=11)
    small = reverb_ir(t60=0.95, seed=23, predelay=0.006, damping=0.5)
    out: dict[str, np.ndarray] = {}
    for name, stem in score.stems.items():
        wet = stem.dry
        send = stem.room
        if name == "pluck":
            echoes = ping_pong(stem.echo, BEAT * 3 // 4, 0.5, taps=4)
            wet = wet + echoes
            send = send + 0.5 * echoes
        if np.any(send):
            wet = wet + convolve(send, small if name in ("perc", "pulse") else hall)
        # Nothing in the score sounds below 41 Hz, so the three low stems are
        # cut steeply under that and no rumble is left under 30 Hz.
        corner, order = {
            "pulse": (36.0, 4),
            "perc": (36.0, 4),
            "bass": (36.0, 4),
            "strings": (45.0, 2),
            "pluck": (85.0, 2),
        }[name]
        wet = highpass(wet, corner, order)
        if name in ("strings", "pluck"):
            # A little air on top, so the mix is not dull on small speakers.
            wet = shelf(wet, 6000.0, 3.0, high=True)
        out[name] = wet
    curves, table = stem_trims(out)
    # The end: everything fades with the fold of the last picture (3:57.6)
    # and the file is digital zero from 3:58.0. The start: bars 1 and 2 are
    # digital zero.
    end = at(120)
    fade = 0.5 + 0.5 * np.cos(np.pi * np.arange(SR) / SR)
    duck = duck_curve()
    for name in STEMS:
        out[name] = (out[name].T * curves[name]).T
        if name in ("strings", "bass"):
            out[name] = (out[name].T * duck).T
    depths, shares, dips = voice_depths(out)
    pieces = voice_pieces()
    voice = voice_curve(pieces, depths)
    low_voice = voice_curve(
        pieces, [d * s for d, s in zip(depths, shares, strict=True)]
    )
    bent: dict[str, dict[str, float]] = {}
    keep, keep_low = openings(), openings(low=True)
    for name in STEMS:
        curve, low_curve = voice, low_voice
        if name == "perc":
            curve, low_curve = voice * keep, low_voice * keep_low
        wet = under_voice(out[name], curve, *DUCK_DB[name], low_curve)
        if name in SOFT_CEILING:
            # Bend the tallest peaks of the drums and plucks, as a tape
            # machine would. Everything below half the ceiling is untouched.
            top = SOFT_CEILING[name]
            tallest = float(np.max(np.abs(wet)))
            above = float(np.sum(np.abs(wet).max(axis=1) > 0.5 * top) / SR)
            wet = soft_knee(wet, top)
            bent[name] = {
                "ceiling_dbfs": round(float(20.0 * np.log10(top)), 1),
                "tallest_peak_before_dbfs": round(
                    float(20.0 * np.log10(max(tallest, 1e-12))), 1
                ),
                "tallest_peak_after_dbfs": round(
                    float(20.0 * np.log10(max(float(np.max(np.abs(wet))), 1e-12))), 1
                ),
                "seconds_above_the_knee": round(above, 2),
            }
        wet[end - SR : end] = (wet[end - SR : end].T * fade).T
        wet[end:] = 0.0
        wet[: at(3)] = 0.0
        out[name] = wet
    edge = max(stem.edge for stem in score.stems.values())
    info = {
        "stem_trims_db": table,
        "soft_ceilings": bent,
        "voice_dips": dips,
        "voices_left_to_the_score": [
            {"from_seconds": a, "to_seconds": b, "voice": label}
            for a, b, label in VOICES_BY_SCORE
        ],
        "events": score.count,
        "starts": score.starts(),
        "sounds_placed": sum(len(stem.starts) for stem in score.stems.values()),
        "largest_first_or_last_sample_dbfs": round(
            float(20.0 * np.log10(max(edge, 1e-12))), 1
        ),
    }
    if verbose:
        print("stem trims in dB, by scene:")
        for scene, row in table.items():
            print(f"  {scene:>2s}  " + "  ".join(f"{n} {row[n]:+6.1f}" for n in STEMS))
        print(
            "dip under each voice (loudest 3 s in the speech band before and with"
            " it, quietest second with it, depth and low share of each piece):"
        )
        for dip in dips:
            deep = " ".join(
                f"{piece['depth']:.2f}/{piece['share_of_the_low_end']:.2f}"
                for piece in dip["pieces"]
            )
            floor = dip["quietest_second_with_the_dip_db_rms"]
            print(
                f"  {dip['from_seconds']:7.2f} to {dip['to_seconds']:7.2f}"
                f"  {dip['loudest_3_s_in_the_speech_band_before_the_dip_lufs']:6.1f}"
                f"  {dip['loudest_3_s_in_the_speech_band_with_the_dip_lufs']:6.1f}"
                f"  {'-' if floor is None else f'{floor:6.1f}'}  {deep}"
            )
    return out, info
