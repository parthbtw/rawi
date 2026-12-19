"""The hand written parts of the sound report.

The numbers in the report are measured from the rendered files. What is
here is what no meter can produce: the list of what the music does and when,
what changed since the last version, the choices that were made, and what
could not be checked.
"""

from __future__ import annotations

from .music import FACTS_BAR, LANGUAGES_BAR, ROOM_BAR, bars_left_in_scene_4


def _end_of_scene_4() -> list[tuple[int, float, str]]:
    """What the music does from the return of the motif to the end of scene 4.

    The motif returns on FACTS_BAR, which moves with the picture, so what
    falls on which bar is worked out here and not written down by hand.
    """
    said: dict[int, list[str]] = {
        FACTS_BAR: [
            "The motif returns in full with the first fact, softly, over warm strings."
        ],
        FACTS_BAR + 2: ["The second half of the motif."],
    }
    left = bars_left_in_scene_4()
    if left > 1:
        said.setdefault(FACTS_BAR + 4, []).append("The motif's answer begins.")
    said.setdefault(37, []).append("A shaker joins.")
    if left >= 1:
        said.setdefault(38, []).append("Three notes climb.")
    said.setdefault(38, []).append("A soft rise leads into the next scene.")
    return [(bar, 1, " ".join(texts)) for bar, texts in sorted(said.items())]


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
    *_end_of_scene_4(),
    (39, 1, "The groove starts: a light hand drum, bass and the first two bars"
            " of the motif."),
    (41, 1, "The plucked string rings one long note into the example story's one"
            " sentence (1:21.3 to 1:23.9), then leaves the line to the thread"
            " pluck that lights up the heritage word."),
    (43, 3, "As the word page opens, a rising answer from the strings."),
    (44, 1, "The motif in full."),
    (46, 1, "Low strings join."),
    (47, 4, "A short drum fill."),
    (48, 1, "The motif's answer, doubled an octave lower."),
    (49, 3, "A rising answer from the strings and a half bar drum fill."),
    (50, 1, "A fuller drum pattern, and the first half of the motif."),
    (52, 1, "The stall's voice speaks (1:42.0 to 1:45.8). The plucked string"
            " keeps to single long notes."),
    (54, 1, "Low strings join."),
    (56, 1, "The second half of the motif, and a rising answer from the strings."),
    (58, 1, "The lift, as the poster comes out of the printer: the chords turn"
            " to F, C, D minor, B flat, the line moves higher with its low"
            " octave, a low hit lands, high strings join, the shaker doubles its"
            " speed and claps join on beats 2 and 4."),
    (61, 1, "The card's own sound plays on the visitor's phone (2:00.4 to"
            " 2:09.8) and the music steps back: the same four chords, single"
            " long notes of the motif, no claps. The lift's last note rings on"
            " into the voice."),
    (65, 3, "A half bar drum fill and a rise into bar 66."),
    (66, 1, "One hit, in the clear just after the visitor's voice, then the"
            " music holds back for one voice: held strings, a soft pulse,"
            " single notes."),
    (ROOM_BAR - 1, 3, "A half bar drum fill and a rise."),
    (ROOM_BAR, 1, "The room opens: the largest hit of the scene, as the"
                  " speaker's last word fades, and full strings from the bottom"
                  " to the top, far out to the sides. The music comes all the"
                  " way up as the voice ends. The drums stay light."),
    (LANGUAGES_BAR - 1, 3, "The three phones arrive after a short fill, with a"
                           " hit. A clap marks each language as it is named, on"
                           " beat 4 and on beats 2 and 4 of the next bar."),
    (LANGUAGES_BAR, 1, "A fuller drum, jingles, and the strings take the motif."),
    (76, 3, "A low hit as the camera pulls back to the room's big screen."),
    (LANGUAGES_BAR + 4, 1, "The build: the drum drives on every sixteenth note,"
                           " then a hit on every beat of bar 80 and a rise that"
                           " lands on bar 81. Beat 4 of bar 78 (2:35.5) is left"
                           " to the poster that comes out of the thread."),
    (81, 1, "The peak. A low hit on beats 1 and 3 of every bar to bar 84, one for"
            " each screen that snaps in, and the motif on the strings."),
    (85, 1, "The turn: the low hits lift and the line climbs through B flat and C."),
    (86, 1, "A half bar drum fill and a rise."),
    (86, 3, "The last big hit, on D, with a long tail."),
    (88, 1, "The pad of the next scene starts to grow through the tail."),
    (89, 1, "Only a pad is left: the chords are held low and, an octave higher,"
            " in the range that a phone speaker can play."),
    (91, 1, "A slow soft pulse on beats 1 and 3 joins the pad. There is room here"
            " for the low hits of the chart."),
    (103, 1, "The first line on screen: a soft swell, and the motif once more,"
             " warm and simple, over low strings."),
    (106, 1, "The second line: a soft swell, and the line lifts."),
    (109, 1, "The third line: a soft swell, and the phrase comes down."),
    (111, 1, "The last phrase falls and touches E flat."),
    (112, 1, "It lands on D. The music falls away while the thread rises."),
    (113, 1, "The mark opens: an open D and A, strummed softly, and a held D"
             " starts under the card, low and an octave higher, with the low"
             " tone that opened the film."),
    (116, 1, "The card stands still for its code: a low D is plucked."),
    (117, 1, "A soft A."),
    (118, 1, "A soft D, an octave higher. The held D goes on under the card."),
    (119, 3, "Everything fades with the fold (3:57.6)."),
    (120, 1, "Digital silence from here to the end."),
]  # fmt: skip

# What is new since the version before, for someone who knows that one.
CHANGES: list[str] = [
    "The music now ducks under every voice by itself, by band, and finds the"
    " depth of each dip by measurement (section 6). The film's mix sets its"
    " own duck of the music to 0 for this version.",
    "Scene 7 follows the picture: it holds back for the one voice from 2:10,"
    " opens wide with its largest hit at 2:18.0 and gives the motif to the"
    " strings at 2:26.0. Version 1 opened at its full width at 2:10.",
    "Scene 8 follows the storyboard: four bars of hits on beats 1 and 3, the"
    " turn at 2:48.0 and one last big hit at 2:51.0. Version 1 ran the peak"
    " to 2:56.",
    "Scene 2 follows the picture: the word at 0:10.0 with the ring of the"
    " thread, the count from 0:21.0 and the number at 0:22.0. Nothing hits"
    " at 0:25.0 any more.",
    "Rendered again on 19 December at 04:39 Dubai for the times of the"
    " retake: the two voices of the live take now end at 0:57.4, the example"
    " story's sentence is at 1:21.3, and a new voice, the card's own sound on"
    " a visitor's phone, speaks from 2:00.4 to 2:09.8. The music dips for each"
    " of them.",
    "Scene 4: the motif returns in full at 1:04.0, with the first fact, and"
    " now plays in the clear after the voices.",
    "Scenes 5 and 6 are written around the voices of the retake (rendered on"
    " 19 December at 05:25 Dubai). In scene 5 the motif's first two bars come"
    " before the example story's sentence and the motif plays in full from"
    " 1:26.0, after it. In scene 6 the lift moves to 1:54.0, with the poster,"
    " and the music steps back under the visitor's voice, which now speaks"
    " where the lift was. The hit that opens scene 7 at 2:10.0 is no longer"
    " held down by the dip of that voice.",
    "A floor under the voices, in the same render. The film's review measures"
    " the plain level of each second and asks that the music never falls"
    " into a hole while someone speaks. The dip now spares the music below"
    " 200 Hz as far as that needs, so under every voice of a second or more"
    " no second of music is quieter than -31.5 dB RMS before mastering. The"
    " margins under a voice are now counted inside the band that speech"
    " needs, and are larger there than before (20 and 26 LU, where they were"
    " 13 and 20 over the whole range). The held bass under the live take of"
    " scene 4 is fuller, to carry the floor there.",
    "Scene 7: the music now steps back under the speaker of the live room"
    " (2:13.2 to 2:18.2), so the film's mix no longer needs a dip of its own"
    " there. The hit at 2:18.0, where the room opens, keeps its deep body"
    " under the speaker's last word.",
    "Scene 7 follows the picture of the film's version 6 (rendered on 19"
    " December at 05:54 Dubai): the room's speaker ends at 2:18.2, the three"
    " phones arrive at 2:25.0 with a clap for each language at 2:25.5, 2:26.5"
    " and 2:27.5, the strings take the motif at 2:26.0, a low hit marks the"
    " camera pulling back to the big screen at 2:31.0, and the drums leave"
    " 2:35.5 to the poster.",
    "Scene 10 has three phrases of three bars, one for each line on screen.",
    "The end follows the last picture (rendered on 19 December at 05:34"
    " Dubai): the strum lands at 3:44.0, as the mark opens, and a dark held D"
    " carries the still card, with three soft plucks, to the fold at 3:57.6."
    " The file is silent from 3:58.0. The delivery before died by 3:56.0, and"
    " version 1 was silent from 3:51.8.",
    "A cleaner low end: the drums, the pulse and the bass have a steeper low"
    " cut. In scene 2, what lies under 30 Hz was 27.4 dB below the level of"
    " the scene in version 1, which missed this project's yardstick of 30."
    " Section 1 has the new figure.",
    "Less work for the limiter: its deepest cut was 5.2 dB in version 1."
    " The drums and the pulse of the loud scenes are now set by the size of"
    " their strokes, three stems have a soft ceiling of their own, and the"
    " tallest peaks of the mix are rounded before the limiter (section 10).",
    "For small speakers, new since version 2 was first delivered (19 December,"
    " 03:38 Dubai): a low hit is now three drum skins struck together, an"
    " octave apart, where it was one. The two smaller skins die away within a"
    " tenth of a second and are what a laptop or a phone speaker plays of"
    " the hit. The pad of scene 9 and of the last picture is held an octave"
    " higher as well and reaches 800 Hz. Section 7 now measures every scene"
    " and the big landings through a stand-in for each speaker.",
    "Seven of the designed sounds were rebuilt the same way in that delivery:"
    " the three low hits, the two stamps (more of the paper, and the knock of"
    " the handle) and the two taps (the ring of the glass). Their names,"
    " lengths and peaks are unchanged, and the two taps are as loud as they"
    " were. The other 28 files are the same, sample for sample. Section 14"
    " now gives the loudness of every designed sound and what the two"
    " stand-ins take away from it.",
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
        "Inside the band that speech needs (250 Hz to 5 kHz), the music sits"
        " at least 20 LU under every voice, and 26 LU under the two voices"
        " that are people speaking Emirati Arabic over music: the one word of"
        " scene 2 and the live take of scene 4.",
        "The film asks that each word of an Emirati voice is clear, and what"
        " makes a word clear lies in that band. 20 LU there is the 20 dB of"
        " the accessibility yardstick in section 6, for every voice; the two"
        " Emirati voices get more, because the film is about hearing them."
        " A voice cue of the film's cue sheet can ask for its own figure.",
    ),
    (
        "Under a voice the music keeps part of its low end, below 200 Hz, so"
        " that no second of it falls under -31.5 dB RMS before mastering.",
        "The film's review asked that the music never drops into a hole while"
        " someone speaks, in a measure of the plain level of each second."
        " Holding that level in the band would take the room the words need."
        " Below 200 Hz a voice carries little of what makes its words clear,"
        " so the floor is held there, and only as far as it needs. Over the"
        " whole range the margin under a voice is therefore smaller than in"
        " the band (section 6).",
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
        " phones come at 2:25.0.",
        "The director confirmed that the code is final over the storyboard."
        " The three moments that follow the picture are three numbers at the"
        " top of the score, so a change renders in about a minute.",
    ),
    (
        "A clap marks each of the three languages as it is named in scene 7.",
        "The names appear on beat 4 and on beats 2 and 4 of the next bar,"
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
        "The low hits, the stamp and the tap each carry a second, higher"
        " layer, and the pad of the two scenes without a voice (9 and the"
        " end) is held an octave higher as well.",
        "Most of a deep sound lies below what a laptop or a phone speaker can"
        " play, and the film will be watched on both. So each of these sounds"
        " has a part that such a speaker plays: two smaller skins above the"
        " large one, the knock of the stamp's handle, the ring of the glass,"
        " the upper octave of the pad. On a full speaker the deep part still"
        " leads. Under a voice (scene 4) the pad stays low and dark.",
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
        " seconds and for the last two, and the low tone that opens the"
        " film is the last thing to fade.",
        "The film asks for true silence twice, in its first seconds and in"
        " its last. The card stands still for ten seconds so that its code"
        " can be read, and the held D keeps it from standing in silence.",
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
    "Over the whole range, low end included, the music sits less far under"
    " a voice than in the band that speech needs (the two columns of section"
    " 6), and less than the 20 dB of the accessibility yardstick. That is the"
    " price of the floor. The floor itself lies mostly below 200 Hz, which a"
    " phone or laptop speaker plays little of, so on such a speaker the music"
    " under a voice is quieter than the floor figures say.",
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
    "On a phone speaker the low end is still the weakest part of the music."
    ' Scene 2 loses the most there (the first table under "On small'
    ' speakers" in section 7): its weight is in the low hits and the thumps,'
    " and what a phone plays of it is mainly the tick of the muted string and"
    " the clicks. The first instant of a big landing loses more than any"
    " whole scene (the second table). The hits were rebuilt and lose less"
    " than they did, but a deep hit cannot be made to sound deep on a phone.",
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
    "Playback on real phone and laptop speakers was not tried. The small"
    " speaker figures of section 7 come from a plain filter that stands in"
    " for such a speaker. A real one also distorts when it is driven hard,"
    " and one model differs from the next.",
    "The three example films were measured for loudness, tone balance and"
    " their loss on the same two stand-ins only, to set the yardsticks."
    " Nothing of their sound is in this film.",
]

# What the three example films lose on the small speaker stand-ins over their
# whole length, in dB, measured once with `measure.small_speaker_loss`. Their
# sound is not in the repository and nothing of it is in this film.
EXAMPLES_SMALL_SPEAKERS: dict[str, tuple[float, float, float]] = {
    "laptop": (-0.9, -1.9, -3.1),
    "phone": (-1.6, -3.3, -5.5),
}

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
