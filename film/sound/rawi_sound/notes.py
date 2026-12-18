"""The hand written parts of the sound report.

The numbers in the report are measured from the rendered files. What is
here is what no meter can produce: the list of what the music does and when,
the choices that were made, and what could not be checked.
"""

from __future__ import annotations

# What the music does, as (bar, beat, text). The report prints the film time
# of each line from the bar and the beat, so the two can never disagree.
CUES: list[tuple[int, float, str]] = [
    (1, 1, "Digital silence. Nothing at all in bars 1 and 2."),
    (3, 1, "A very low tone on D (73 Hz) grows out of the silence, far below a voice."),
    (5, 1, "The dry pulse arrives: a muted string on every eighth note, a click on"
           " every beat and a low hit on the bar line. No melody."),
    (6, 1, "A low hit on each bar line from here to bar 12."),
    (9, 1, "A bigger hit. The pulse tightens: thumps on every beat, clicks between"
           " the beats, and two cold high notes a semitone apart lean in."),
    (11, 3, "An extra low hit on beat 3 of bars 11 and 12."),
    (13, 1, "One bar of drum fill with a rise that is loudest as it lands on bar 14."),
    (14, 1, "The rise has stopped. One bowed D leans in while the pieces are pulled"
            " into one thread."),
    (14, 2.5, "The first warm chord lands as the ground opens: a strummed B flat"
              " chord with its ninth, strings, bass and a soft low hit."),
    (15, 1, "The motif is heard for the first time, over D minor, B flat, F and C."),
    (19, 1, "Calm and sparse, to sit far under a speaking voice: a dark pad below"
            " the range of speech, a soft pulse on beats 1 and 3, single notes of"
            " the motif."),
    (36, 1, "The motif gathers again over two bars."),
    (38, 1, "Three rising notes and a soft rise lead into the next scene."),
    (39, 1, "The groove starts: a light hand drum, bass and the motif in full."),
    (43, 1, "The motif's answer."),
    (47, 1, "Three bars that climb, with a half bar drum fill at the end of bar 49."),
    (50, 1, "A fuller drum pattern. The strings grow."),
    (54, 1, "Low strings join."),
    (58, 1, "High strings join, the shaker doubles its speed and the motif is"
            " doubled an octave lower."),
    (62, 1, "The lift: the chords turn to F, C, D minor, B flat, the motif moves"
            " higher and claps join on beats 2 and 4."),
    (65, 3, "A half bar drum fill and a rise into bar 66."),
    (66, 1, "The widest sound: full strings carry the motif, with a low hit on the"
            " first beat."),
    (70, 1, "A fuller drum and short bowed notes that drive the strings."),
    (74, 1, "The drum drives on every sixteenth note, jingles join and the plucked"
            " string plays tremolo."),
    (78, 1, "A three bar build: a growing drum fill and a two bar rise that lands"
            " on bar 81."),
    (81, 1, "The peak. A low hit on beats 1 and 3 of every bar until bar 88, thumps"
            " on beats 2 and 4."),
    (88, 3, "A half bar drum fill."),
    (89, 1, "The last hit, with a long tail."),
    (90, 1, "Only a dark pad is left."),
    (91, 1, "A slow soft pulse on beats 1 and 3 joins the pad. There is room here"
            " for the low hits of the chart."),
    (103, 1, "The motif once more, warm and simple, over low strings."),
    (107, 1, "The motif's answer."),
    (111, 1, "The last phrase falls and touches E flat."),
    (112, 1, "It lands on D. The music falls away: one note on D."),
    (114, 1, "One note on A."),
    (116, 1, "The last low D. It has died before 3:56."),
    (119, 1, "Digital silence from here to the end."),
]  # fmt: skip

# Choices made without asking, as (choice, why).
CHOICES: list[tuple[str, str]] = [
    (
        "The music is composed and synthesised in code. Nothing is sampled,"
        " recorded or licensed.",
        "The licence is clean (it is original work), every beat is on the grid"
        " at sample accuracy, and any change renders in under a minute.",
    ),
    (
        "D minor, four chords (D minor, B flat, F, C) and one short motif in a"
        " three, three, two rhythm.",
        "One idea that the viewer can recognise when it returns in scenes 3,"
        " 5, 6, 7, 8 and 10.",
    ),
    (
        "The light regional colour is a frame drum pattern and a plucked string"
        " that touches E flat on its way down to D.",
        "The brief asks for a light regional feel. It is new music and no file"
        " or note calls it the traditional music of any place.",
    ),
    (
        "In bar 14 the first warm chord lands at 0:26.75, not at 0:26.0.",
        "The director fixed the picture: the pieces are pulled into one thread"
        " from 0:26.0 and the ground opens at 0:26.75. A single bowed note"
        " covers the pull and the chord lands with the ground.",
    ),
    (
        "Scene 4 holds no drums and keeps its notes sparse. It is the quietest"
        " scene with music in it (the loudness table has the numbers).",
        "A real voice speaks for most of the scene and every word must be clear.",
    ),
    (
        "Bar 89 is one last hit with a long tail, not a hard stop.",
        "The storyboard asks for a long tail into the next bar, and the calm"
        " scene after it starts softer that way.",
    ),
    (
        "The full mix is mastered to about -16 LUFS with the true peak under"
        " -2 dB, as the sound brief asks, not to the film's final -14 LUFS.",
        "The film's final loudness is set on the finished mix with the voices"
        " and the designed sounds in it.",
    ),
    (
        "35 designed sounds were delivered, two more than asked: two low"
        " thread plucks (D3 and A3).",
        "A lower pluck suits a dark ground. All plucks are in D minor, so any"
        " of them fits the music at any point.",
    ),
    (
        "Each stem carries its own echo and room.",
        "The stems add up to the full mix exactly, so the director can rebalance"
        " or duck one stem without the sound of the others changing.",
    ),
]

# What is known to be imperfect in this version, and what happens about it.
KNOWN_ISSUES: list[str] = [
    "Scene 2 holds a little more energy under 30 Hz than this project's own"
    " yardstick allows. It comes from the short bursts of low noise inside"
    " the low hits. It is too quiet and too low to be heard on ordinary"
    " speakers, and v2 removes it with a steeper low cut on the drums.",
    "The four rises (into 0:26.0, 1:16.0, 2:10.0 and 2:40.0) stop at full"
    " level on the bar line they lead into. Three of them land under a hit."
    " The one into 0:26.0 lands under a single soft note, on purpose, as a"
    " breath before the first warm chord, but its stop may be heard as abrupt."
    " From v2 the last 1.5 ms of every rise is rounded off and a test checks"
    " that every sound in the score starts and ends at zero.",
    "At the loudest hits the limiter turns the mix down more than it should"
    " for a moment (section 8 has the number). v2 lowers the tallest peaks"
    " before the limiter so that it has less to do.",
    "Scene 7 opens at its full width at 2:10.0. The storyboard has a real"
    " voice from 2:10 and the widest sound at 2:16, so v2 holds the opening"
    " back until 2:16.",
]

# What the measurements cannot tell.
NOT_CHECKED: list[str] = [
    "Nobody has listened to any of this. Every statement in this report is a"
    " measurement or a picture. Whether the music is pleasant, whether the"
    " motif is memorable and whether the instruments sound natural can only"
    " be judged by ear. Parth must listen to it.",
    "The balance between the instruments is set by loudness numbers. A"
    " listener may still want a stem louder or quieter. Each stem's level in"
    " each scene is one number in the score, so that is a quick change.",
    "The music was measured alone. How it sits with the voices and the"
    " designed sounds in the film's final mix is checked on the film.",
    "Playback on phone and laptop speakers was not tried. The meters only"
    " show that the tone balance is close to the three example films.",
    "The three example films were measured for loudness and tone balance"
    " only, to set the yardsticks. Nothing of their sound is in this film.",
]
