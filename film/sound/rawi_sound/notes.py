"""The hand written parts of the sound report.

The numbers in the report are measured from the rendered files. What is
here is what no meter can produce: the list of what the music does and when,
what changed since the last version, the choices that were made, and what
could not be checked.
"""

from __future__ import annotations

from .music import FACTS_BAR, LANGUAGES_BAR, ROOM_BAR

# What the music does, as (bar, beat, text). The report prints the film time
# of each line from the bar and the beat, so the two can never disagree. The
# three moments that follow the picture take their bar from the score.
CUES: list[tuple[int, float, str]] = [
    (1, 1, "Digital silence. Nothing at all in bars 1 and 2."),
    (3, 1, "A very low tone on D (73 Hz) grows out of the silence, far below a voice."),
    (4, 1, "Low strings lean into the bar line as the first voice ends."),
    (5, 1, "The dry pulse arrives with a low hit: a muted string on every eighth"
           " note and a click on every beat. No melody."),
    (6, 1, "One word of the voice is heard again. For two beats the pulse steps"
           " back and nothing hits. The thread rings softly on D."),
    (7, 1, "A low hit, and the thread rings on E flat, one step away: the word"
           " as it was misheard."),
    (8, 1, "A low hit. D and E flat ring together and are cut short where the"
           " frame splits."),
    (9, 1, "A bigger hit and an open D and A. The pulse tightens: thumps on every"
           " beat, clicks between the beats, and two cold high notes a semitone"
           " apart lean in."),
    (11, 3, "The count runs: a tick on every sixteenth note grows towards the bar"
            " line."),
    (12, 1, "The number lands: the biggest hit of the scene."),
    (13, 1, "One bar of drum fill with a rise that is loudest as it lands on bar 14."),
    (14, 1, "The rise has stopped. One bowed D leans in while the pieces are pulled"
            " into one thread."),
    (14, 2.5, "The first warm chord lands as the ground opens: a strummed B flat"
              " chord with its ninth, strings, bass and a soft low hit."),
    (15, 1, "The motif is heard for the first time, over D minor, B flat, F and C."),
    (19, 1, "Calm and sparse, to sit far under a speaking voice: a dark pad below"
            " the range of speech, a soft pulse on beats 1 and 3, single notes of"
            " the motif."),
    (FACTS_BAR, 1, "The first fact has just appeared: the motif returns in full,"
                   " softly, over warm strings."),
    (FACTS_BAR + 2, 1, "The second half of the motif, for the second fact. A"
                       " shaker joins at 1:12.0."),
    (38, 1, "A soft rise leads into the next scene."),
    (39, 1, "The groove starts: a light hand drum, bass and the first bar of the"
            " motif."),
    (40, 1, "The example story speaks one sentence. The plucked string keeps to"
            " two long notes under it."),
    (42, 1, "The motif in full."),
    (46, 1, "The motif's answer, doubled an octave lower. Low strings join."),
    (49, 3, "A rising answer from the strings and a half bar drum fill."),
    (50, 1, "A fuller drum pattern, and the first half of the motif."),
    (52, 1, "The stall's voice speaks. The plucked string keeps to single long"
            " notes."),
    (54, 1, "Low strings join."),
    (56, 1, "The second half of the motif, and a rising answer from the strings."),
    (58, 1, "High strings join, the shaker doubles its speed and the motif's"
            " answer is doubled an octave lower."),
    (62, 1, "The lift, as a visitor reads the card: the chords turn to F, C,"
            " D minor, B flat, the line moves higher, a low hit lands and claps"
            " join on beats 2 and 4."),
    (65, 3, "A half bar drum fill and a rise into bar 66."),
    (66, 1, "One hit, then the music holds back for one voice: held strings, a"
            " soft pulse, single notes."),
    (ROOM_BAR - 1, 3, "A half bar drum fill and a rise."),
    (ROOM_BAR, 1, "The room opens: the largest hit of the scene, in a breath of the"
                  " voice, and full strings from the bottom to the top, far out"
                  " to the sides. The drums stay light while the voice goes on."),
    (LANGUAGES_BAR, 1, "The three phones: a fuller drum, jingles, and the strings"
                       " take the motif. A clap marks each language as it is"
                       " named, on beats 2 and 4 and on beat 2 of the next bar."),
    (LANGUAGES_BAR + 4, 1, "The build: the drum drives on every sixteenth note,"
                           " then a hit on every beat of bar 80 and a rise that"
                           " lands on bar 81."),
    (81, 1, "The peak. A low hit on beats 1 and 3 of every bar to bar 84, one for"
            " each screen that snaps in, and the motif on the strings."),
    (85, 1, "The turn: the low hits lift and the line climbs through B flat and C."),
    (86, 1, "A half bar drum fill and a rise."),
    (86, 3, "The last big hit, on D, with a long tail."),
    (88, 1, "The pad of the next scene starts to grow through the tail."),
    (89, 1, "Only a dark pad is left."),
    (91, 1, "A slow soft pulse on beats 1 and 3 joins the pad. There is room here"
            " for the low hits of the chart."),
    (103, 1, "The first line on screen: a soft swell, and the motif once more,"
             " warm and simple, over low strings."),
    (106, 1, "The second line: a soft swell, and the line lifts."),
    (109, 1, "The third line: a soft swell, and the phrase comes down."),
    (111, 1, "The last phrase falls and touches E flat."),
    (112, 1, "It lands on D. The music falls away."),
    (113, 1, "A dark held D starts under the address and the code, and with it the"
             " low tone that opened the film."),
    (114, 1, "An open D and A, strummed softly, as the mark opens."),
    (116, 1, "One last low D is plucked. The held D fades from here."),
    (119, 1, "Digital silence from here to the end."),
]  # fmt: skip

# What is new since the version before, for someone who knows that one.
CHANGES: list[str] = [
    "The music now ducks under every voice by itself, by band, and finds the"
    " depth of each dip by measurement (section 6). The film's mix sets its"
    " own duck of the music to 0 for this version.",
    "Scene 7 follows the picture: it holds back for the one voice from 2:10,"
    " opens wide with its largest hit at 2:18.0 and gives the motif to the"
    " strings at 2:28.0. Version 1 opened at its full width at 2:10.",
    "Scene 8 follows the storyboard: four bars of hits on beats 1 and 3, the"
    " turn at 2:48.0 and one last big hit at 2:51.0. Version 1 ran the peak"
    " to 2:56.",
    "Scene 2 follows the picture: the word at 0:10.0 with the ring of the"
    " thread, the count from 0:21.0 and the number at 0:22.0. Nothing hits"
    " at 0:25.0 any more.",
    "Scene 4: the motif returns in full at 1:06.0, on the bar line after the"
    " first fact appears.",
    "Scenes 5 and 6 are written around the real lengths of the voices: one"
    " sentence in scene 5, the stall once in scene 6. The motif plays more,"
    " and the lift at 2:02.0 is played in full.",
    "Scene 10 has three phrases of three bars, one for each line on screen.",
    "The end: a dark held D sounds under the address and the code and has"
    " died by 3:56.0. Version 1 was silent from 3:51.8.",
    "A cleaner low end: the drums, the pulse and the bass have a steeper low"
    " cut. In scene 2, what lies under 30 Hz was 27.4 dB below the level of"
    " the scene in version 1, which missed this project's yardstick of 30."
    " Section 1 has the new figure.",
    "Less work for the limiter: its deepest cut was 5.2 dB in version 1."
    " The drums and the pulse of the loud scenes are now set by the size of"
    " their strokes, three stems have a soft ceiling of their own, and the"
    " tallest peaks of the mix are rounded before the limiter (section 10).",
]

# Choices made without asking, as (choice, why).
CHOICES: list[tuple[str, str]] = [
    (
        "The music is composed and synthesised in code. Nothing is sampled,"
        " recorded or licensed.",
        "The licence is clean (it is original work), every beat is on the grid"
        " at sample accuracy, and any change renders in about a minute.",
    ),
    (
        "D minor, four chords (D minor, B flat, F, C) and one short motif in a"
        " three, three, two rhythm.",
        "One idea that the viewer can recognise when it returns in scenes 3,"
        " 4, 5, 6, 7, 8 and 10.",
    ),
    (
        "The light regional colour is a frame drum pattern and a plucked string"
        " that touches E flat on its way down to D.",
        "The brief asks for a light regional feel. It is new music and no file"
        " or note calls it the traditional music of any place.",
    ),
    (
        "In scene 2 the thread rings on D for the word as it was said and on"
        " E flat for the word as it was misheard.",
        "The two words differ by one letter, and the two notes by one step."
        " E flat is the same note that the motif touches later on its way home"
        " to D.",
    ),
    (
        "The music sits at least 13 LU under a voice, and 20 LU under the"
        " two voices that are people speaking Emirati Arabic over music: the"
        " one word of scene 2 and the live take of scene 4.",
        "The film asks that each word of an Emirati voice is clear, and the"
        " film is about hearing those voices, so they get the room that a"
        " recording of speech should have (the 20 dB of the accessibility"
        " yardstick in section 6). The 13 LU is for the two computer voices"
        " that speak over the groove. Both figures are close to the room that"
        " the film's first cut gave the same voices with version 1 of the"
        " music and the mix's own duck. A voice cue of the film's cue sheet"
        " can ask for its own figure.",
    ),
    (
        "The dip is by band and by stem, not one fader on the whole music.",
        "A voice needs the band from 250 Hz to 5 kHz. The strings and the"
        " plucked string live there and step back most. The drums and the"
        " bass keep the beat, so the film does not lose its drive each time"
        " someone speaks.",
    ),
    (
        "The score follows the times in the film's scene code where they"
        " differ from the storyboard: the room opens at 2:18.0 and the three"
        " phones come at 2:28.0.",
        "The director confirmed that the code is final over the storyboard."
        " The three moments that follow the picture are three numbers at the"
        " top of the score, so a change renders in about a minute.",
    ),
    (
        "A clap marks each of the three languages as it is named in scene 7.",
        "The names appear on beats 2 and 4 and on beat 2 of the next bar,"
        " which is where a clap falls in this rhythm anyway.",
    ),
    (
        "In the loud scenes the drums and the pulse are set by the size of"
        " their strokes, not by a loudness number.",
        "A stroke that is too tall is cut by the limiter, and the whole mix"
        " dips with it. Sized to fit, a hit keeps its shape. The drums read"
        " quieter than the strings on a loudness meter because a stroke is"
        " short, not because it is small.",
    ),
    (
        "The pad of scene 9 starts to grow two seconds before the scene.",
        "The tail of the last hit has gone by 2:56.0, as asked. Without the"
        " early pad the music would fall silent for a second there, and the"
        " film asks for silence only at its start and its end. The pad holds"
        " the same two notes as the hit, so it reads as the tail going on.",
    ),
    (
        "The end mirrors the start: the music is silent for the first four"
        " seconds and for the last four, and the low tone that opens the"
        " film is the last thing to fade.",
        "The film asks for true silence twice, in its first seconds and in"
        " its last. The held D keeps the last picture from standing in"
        " silence for longer than that.",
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
    "The film has no voice in scene 7 yet, because the take of the live room"
    " had not been cut in when this was rendered. The music does not dip"
    " there. When the film's cue sheet holds that voice, one command renders"
    " the music again from the sheet and it dips for it.",
    "The voices of the live take run to 1:09.8 in this cut, so the first two"
    " bars of the returning motif (1:06.0 to 1:10.0) are under the voice and"
    " are heard only faintly. A retake with shorter voices is planned. The"
    " music is rendered again when its times are in the cue sheet.",
    "The margins are counted against a voice at -17 LUFS, a round figure for"
    " the voices in the film's mix. No voice file was available here, so the"
    " margin was not measured against the real voices: the film's own mix"
    " check does that and has the last word. A voice that is quieter than"
    " that figure, or quieter in places, has less room there.",
    "The calm scenes are darker than the three example films: they hold"
    " less of their energy between 2 and 5 kHz (the table in section 7"
    " against the -12 to -18 dB of the examples). That is the warm sound the"
    " brief asks for, but on a phone speaker it may read as soft. One setting"
    " brightens the strings and the plucked string.",
    "On small speakers the deep hits and the dark pad of scenes 9 and 11"
    " lose most of their weight, because most of their sound lies under"
    " 200 Hz. This was found by filtering the file the way a phone speaker"
    " does, after this version was written, and it is not yet among the"
    " measurements of this report. The next version gives the hits and the"
    " pad a body that small speakers can play, and measures it here.",
    "In the loud scenes the drums read about 8 to 10 LU under the strings"
    " (the table in section 5). That is by design, but whether the drums are"
    " present enough on small speakers can only be judged by ear. One number"
    " for each scene changes it.",
]

# What the measurements cannot tell.
NOT_CHECKED: list[str] = [
    "Nobody has listened to any of this. Every statement in this report is a"
    " measurement or a picture. Whether the music is pleasant, whether the"
    " motif is memorable and whether the instruments sound natural can only"
    " be judged by ear. Parth must listen to it.",
    "The balance between the instruments is set by loudness numbers and by"
    " the size of the drum strokes. A listener may still want a stem louder"
    " or quieter. Each stem's level in each scene is one number in the"
    " score, so that is a quick change.",
    "The music was measured alone. How it sits with the voices and the"
    " designed sounds in the film's final mix is checked on the film.",
    "Whether the dip under a voice sounds natural, or can be heard as the"
    " music moving away, was not judged. The meters only show how far it"
    " goes and how fast.",
    "Playback on real phone and laptop speakers was not tried. The meters"
    " only show that the tone balance is close to the three example films.",
    "The three example films were measured for loudness and tone balance"
    " only, to set the yardsticks. Nothing of their sound is in this film.",
]

# Two outside figures that the margin under a voice can be held against. They
# are context, not rules that this film has to meet.
YARDSTICKS: list[str] = [
    'Broadcast practice. The paper "Speech Loudness in Broadcasting and'
    ' Streaming" (Torcoli and others, https://arxiv.org/abs/2405.17364)'
    " reports that the UK's Digital Production Partnership and older Netflix"
    " guidance recommend that speech is at least 4 LU louder than what plays"
    " behind it.",
    "Accessibility. WCAG 2.1, success criterion 1.4.7 (level AAA,"
    " https://www.w3.org/WAI/WCAG21/Understanding/low-or-no-background-audio.html),"
    " asks for background sounds at least 20 dB lower than the speech in"
    " recordings that are mainly speech. A film with music is not such a"
    " recording, but it shows which way is kinder to a listener who hears"
    " less well.",
]
