# Sound report: music v2 and the designed sounds

Everything below was measured from the files as they were delivered, by the scripts in `film/sound` on the branch `film/launch`. The report is written by `rawi_sound/report.py` from those measurements, so its numbers cannot drift from the files.

**Nobody has listened to this music or to these sounds.** They were built and checked by measurement only. Section 12 says what that leaves open.

## 1. What was asked and what was measured

| Asked for | Measured | Result |
| --- | --- | --- |
| Exactly 240.000 s, 48 kHz, 24 bit, stereo | 11,520,000 samples, 240.000 s, 48,000 Hz, PCM_24, 2 channels | met |
| About -16 LUFS integrated | -16.2 LUFS on this project's meter, -16.2 LUFS on ffmpeg's | met |
| True peak under -2 dB | -2.41 dBTP on this project's meter, -2.4 on ffmpeg's | met |
| The five stems add up to the full mix | The sum of the five stem files equals the full mix file in every sample (largest difference 0 steps of 24 bit) | met |
| True silence in bars 1 and 2 (0:00 to 0:04) | Every sample is zero. The first sample that is not zero is at 0:04.01 | met |
| True silence at the end: the file is digital zero from 3:58.0, after the last picture folds at 3:57.6 | The last sample that is not zero is at 3:58.00. Every sample from 3:58.0 to 4:00.0 is zero | met |
| The music never stops between the two silences, and carries the still card to the fold (this project's yardstick: no half second under -50 LUFS from 0:08 to 3:57.5) | The quietest half second is at 0:10.5: -40.6 LUFS | met |
| The music ducks under every voice (this project's yardstick: inside the band that speech needs, 250 Hz to 5 kHz, its loudest three seconds at least 20 and 26 LU under a voice at -17 LUFS, the larger margin where a person speaks Emirati Arabic) | Under the 6 voices that the music dips for, its loudest three seconds in that band sit 20.9 to 26.8 LU under the voice. The smallest spare over what was asked is 0.8 LU. Over the whole range, low end included, 8.3 to 21.5 LU (section 6) | met |
| No hole under a voice (the film's review: no second of the music quieter than about -30 dB RMS; this file aims at -31.5 before mastering, and the film's mix lifts it about 2 dB more) | Under the 5 voices of a second or more, the quietest second of music is -30.3 dB RMS | met |
| 120 beats a minute, every hit on the grid | Tempo read back from the audio: 120.00 (scene 2), 120.00 (scenes 5 to 8). Of 71 and 424 drum and pulse onsets found, the furthest from a sixteenth note line is 1.0 ms, which is the step of the detector (1 ms) | met |
| No sub rumble under 30 Hz (this project's yardstick: at least 30 dB below the level of each scene) | The most is in scene 2, where what lies under 30 Hz is 34.3 dB below the level of the scene. For the whole film it is 43.3 dB below | met |
| No harsh build-up from 2 to 5 kHz | That band holds between -31.1 and -16.1 dB of the energy of each scene. The three example films hold -12 to -18 dB there, so this music is no sharper than they are | met |
| Stereo that also works on one speaker | Correlation of left and right: 0.83 for the whole film, 0.75 in the widest scene (1 is mono, 0 is unrelated, below 0 would cancel on one speaker) | met |
| Carries on small speakers (this project's yardstick: through a stand-in for a phone speaker the whole film loses no more loudness than the example films do, at most 5.5 dB) | The whole film loses 3.6 dB on the phone stand-in and 1.8 dB on the laptop stand-in. The scene that loses most on a phone is scene 2: 6.9 dB (section 7) | met |
| Little work for the limiter (this project's yardstick: no cut deeper than 3 dB) | Its deepest cut is 2.8 dB, at 2:40.8. It cuts by 2 dB or more for 0.76 s of the 240 (section 10) | met |
| No clicks | Nothing is looped, so there are no loop points. All 3,307 sounds placed in the score start and end at zero (largest first or last sample: -224 dBFS) | met |

## 2. What is new in this version

- The music now ducks under every voice by itself, by band, and finds the depth of each dip by measurement (section 6). The film's mix sets its own duck of the music to 0 for this version.
- Scene 7 follows the picture: it holds back for the one voice from 2:10, opens wide with its largest hit at 2:18.0 and gives the motif to the strings at 2:26.0. Version 1 opened at its full width at 2:10.
- Scene 8 follows the storyboard: four bars of hits on beats 1 and 3, the turn at 2:48.0 and one last big hit at 2:51.0. Version 1 ran the peak to 2:56.
- Scene 2 follows the picture: the word at 0:10.0 with the ring of the thread, the count from 0:21.0 and the number at 0:22.0. Nothing hits at 0:25.0 any more.
- Rendered again on 19 December at 04:39 Dubai for the times of the retake: the two voices of the live take now end at 0:57.4, the example story's sentence is at 1:21.3, and a new voice, the card's own sound on a visitor's phone, speaks from 2:00.4 to 2:09.8. The music dips for each of them.
- Scene 4: the motif returns in full at 1:04.0, with the first fact, and now plays in the clear after the voices.
- Scenes 5 and 6 are written around the voices of the retake (rendered on 19 December at 05:25 Dubai). In scene 5 the motif's first two bars come before the example story's sentence and the motif plays in full from 1:26.0, after it. In scene 6 the lift moves to 1:54.0, with the poster, and the music steps back under the visitor's voice, which now speaks where the lift was. The hit that opens scene 7 at 2:10.0 is no longer held down by the dip of that voice.
- A floor under the voices, in the same render. The film's review measures the plain level of each second and asks that the music never falls into a hole while someone speaks. The dip now spares the music below 200 Hz as far as that needs, so under every voice of a second or more no second of music is quieter than -31.5 dB RMS before mastering. The margins under a voice are now counted inside the band that speech needs, and are larger there than before (20 and 26 LU, where they were 13 and 20 over the whole range). The held bass under the live take of scene 4 is fuller, to carry the floor there.
- Scene 7: the music now steps back under the speaker of the live room (2:13.2 to 2:18.2), so the film's mix no longer needs a dip of its own there. The hit at 2:18.0, where the room opens, keeps its deep body under the speaker's last word.
- Scene 7 follows the picture of the film's version 6 (rendered on 19 December at 05:54 Dubai): the room's speaker ends at 2:18.2, the three phones arrive at 2:25.0 with a clap for each language at 2:25.5, 2:26.5 and 2:27.5, the strings take the motif at 2:26.0, a low hit marks the camera pulling back to the big screen at 2:31.0, and the drums leave 2:35.5 to the poster.
- Scene 10 has three phrases of three bars, one for each line on screen.
- The end follows the last picture (rendered on 19 December at 05:34 Dubai): the strum lands at 3:44.0, as the mark opens, and a dark held D carries the still card, with three soft plucks, to the fold at 3:57.6. The file is silent from 3:58.0. The delivery before died by 3:56.0, and version 1 was silent from 3:51.8.
- A cleaner low end: the drums, the pulse and the bass have a steeper low cut. In scene 2, what lies under 30 Hz was 27.4 dB below the level of the scene in version 1, which missed this project's yardstick of 30. Section 1 has the new figure.
- Less work for the limiter: its deepest cut was 5.2 dB in version 1. The drums and the pulse of the loud scenes are now set by the size of their strokes, three stems have a soft ceiling of their own, and the tallest peaks of the mix are rounded before the limiter (section 10).
- For small speakers, new since version 2 was first delivered (19 December, 03:38 Dubai): a low hit is now three drum skins struck together, an octave apart, where it was one. The two smaller skins die away within a tenth of a second and are what a laptop or a phone speaker plays of the hit. The pad of scene 9 and of the last picture is held an octave higher as well and reaches 800 Hz. Section 7 now measures every scene and the big landings through a stand-in for each speaker.
- Seven of the designed sounds were rebuilt the same way in that delivery: the three low hits, the two stamps (more of the paper, and the knock of the handle) and the two taps (the ring of the glass). Their names, lengths and peaks are unchanged, and the two taps are as loud as they were. The other 28 files are the same, sample for sample. Section 14 now gives the loudness of every designed sound and what the two stand-ins take away from it.

## 3. The files

All in the project files under `film/sound/`. Music v2:

- `music-v2-full.wav`
- `music-v2-stem-pulse.wav`
- `music-v2-stem-perc.wav`
- `music-v2-stem-bass.wav`
- `music-v2-stem-strings.wav`
- `music-v2-stem-pluck.wav`

Each is exactly 240.000 s (11,520,000 samples), 48 kHz, 24 bit, stereo. The stems carry their own echo and room, so they add up to the full mix exactly. What is in each stem:

| Stem | What it holds |
| --- | --- |
| pulse | The muted string that ticks on the beat, the soft thumps and the clicks of scene 2. |
| perc | The hand drum, shaker, jingles, claps, the low hits and the rises. |
| bass | The bass and the very low tone of the opening. |
| strings | The string chords, the string melody, the pad and the air. |
| pluck | The plucked string that carries the motif. |

`sfx/` holds the 35 designed sounds and `sfx-manifest.json`. `report/` holds the pictures. `music-v2-measure.json` and `music-v2-render.json` hold every number of this report.

## 4. What the music does, and when

| Film time | Bar | What happens |
| --- | --- | --- |
| 0:00.0 | 1 | Digital silence. Nothing at all in bars 1 and 2. |
| 0:04.0 | 3 | A very low tone on D (73 Hz) grows out of the silence, far below a voice. |
| 0:06.0 | 4 | Low strings lean into the bar line as the first voice ends. |
| 0:08.0 | 5 | The dry pulse arrives with a low hit: a muted string on every eighth note and a click on every beat. No melody. |
| 0:10.0 | 6 | One word of the voice is heard again. For two beats the pulse steps back and nothing hits. The thread rings softly on D. |
| 0:12.0 | 7 | A low hit, and the thread rings on E flat, one step away: the word as it was misheard. |
| 0:14.0 | 8 | A low hit. D and E flat ring together and are cut short where the frame splits. |
| 0:16.0 | 9 | A bigger hit and an open D and A. The pulse tightens: thumps on every beat, clicks between the beats, and two cold high notes a semitone apart lean in. |
| 0:21.0 | 11, beat 3 | The count runs: a tick on every sixteenth note grows towards the bar line. |
| 0:22.0 | 12 | The number lands: the biggest hit of the scene. |
| 0:24.0 | 13 | One bar of drum fill with a rise that is loudest as it lands on bar 14. |
| 0:26.0 | 14 | The rise has stopped. One bowed D leans in while the pieces are pulled into one thread. |
| 0:26.75 | 14, beat 2.5 | The first warm chord lands as the ground opens: a strummed B flat chord with its ninth, strings, bass and a soft low hit. |
| 0:28.0 | 15 | The motif is heard for the first time, over D minor, B flat, F and C. |
| 0:36.0 | 19 | Calm and sparse, to sit far under a speaking voice: a dark pad below the range of speech, a soft pulse on beats 1 and 3, single notes of the motif. |
| 1:04.0 | 33 | The motif returns in full with the first fact, softly, over warm strings. |
| 1:08.0 | 35 | The second half of the motif. |
| 1:12.0 | 37 | The motif's answer begins. A shaker joins. |
| 1:14.0 | 38 | Three notes climb. A soft rise leads into the next scene. |
| 1:16.0 | 39 | The groove starts: a light hand drum, bass and the first two bars of the motif. |
| 1:20.0 | 41 | The plucked string rings one long note into the example story's one sentence (1:21.3 to 1:23.9), then leaves the line to the thread pluck that lights up the heritage word. |
| 1:25.0 | 43, beat 3 | As the word page opens, a rising answer from the strings. |
| 1:26.0 | 44 | The motif in full. |
| 1:30.0 | 46 | Low strings join. |
| 1:33.5 | 47, beat 4 | A short drum fill. |
| 1:34.0 | 48 | The motif's answer, doubled an octave lower. |
| 1:37.0 | 49, beat 3 | A rising answer from the strings and a half bar drum fill. |
| 1:38.0 | 50 | A fuller drum pattern, and the first half of the motif. |
| 1:42.0 | 52 | The stall's voice speaks (1:42.0 to 1:45.8). The plucked string keeps to single long notes. |
| 1:46.0 | 54 | Low strings join. |
| 1:50.0 | 56 | The second half of the motif, and a rising answer from the strings. |
| 1:54.0 | 58 | The lift, as the poster comes out of the printer: the chords turn to F, C, D minor, B flat, the line moves higher with its low octave, a low hit lands, high strings join, the shaker doubles its speed and claps join on beats 2 and 4. |
| 2:00.0 | 61 | The card's own sound plays on the visitor's phone (2:00.4 to 2:09.8) and the music steps back: the same four chords, single long notes of the motif, no claps. The lift's last note rings on into the voice. |
| 2:09.0 | 65, beat 3 | A half bar drum fill and a rise into bar 66. |
| 2:10.0 | 66 | One hit, in the clear just after the visitor's voice, then the music holds back for one voice: held strings, a soft pulse, single notes. |
| 2:17.0 | 69, beat 3 | A half bar drum fill and a rise. |
| 2:18.0 | 70 | The room opens: the largest hit of the scene, as the speaker's last word fades, and full strings from the bottom to the top, far out to the sides. The music comes all the way up as the voice ends. The drums stay light. |
| 2:25.0 | 73, beat 3 | The three phones arrive after a short fill, with a hit. A clap marks each language as it is named, on beat 4 and on beats 2 and 4 of the next bar. |
| 2:26.0 | 74 | A fuller drum, jingles, and the strings take the motif. |
| 2:31.0 | 76, beat 3 | A low hit as the camera pulls back to the room's big screen. |
| 2:34.0 | 78 | The build: the drum drives on every sixteenth note, then a hit on every beat of bar 80 and a rise that lands on bar 81. Beat 4 of bar 78 (2:35.5) is left to the poster that comes out of the thread. |
| 2:40.0 | 81 | The peak. A low hit on beats 1 and 3 of every bar to bar 84, one for each screen that snaps in, and the motif on the strings. |
| 2:48.0 | 85 | The turn: the low hits lift and the line climbs through B flat and C. |
| 2:50.0 | 86 | A half bar drum fill and a rise. |
| 2:51.0 | 86, beat 3 | The last big hit, on D, with a long tail. |
| 2:54.0 | 88 | The pad of the next scene starts to grow through the tail. |
| 2:56.0 | 89 | Only a pad is left: the chords are held low and, an octave higher, in the range that a phone speaker can play. |
| 3:00.0 | 91 | A slow soft pulse on beats 1 and 3 joins the pad. There is room here for the low hits of the chart. |
| 3:24.0 | 103 | The first line on screen: a soft swell, and the motif once more, warm and simple, over low strings. |
| 3:30.0 | 106 | The second line: a soft swell, and the line lifts. |
| 3:36.0 | 109 | The third line: a soft swell, and the phrase comes down. |
| 3:40.0 | 111 | The last phrase falls and touches E flat. |
| 3:42.0 | 112 | It lands on D. The music falls away while the thread rises. |
| 3:44.0 | 113 | The mark opens: an open D and A, strummed softly, and a held D starts under the card, low and an octave higher, with the low tone that opened the film. |
| 3:50.0 | 116 | The card stands still for its code: a low D is plucked. |
| 3:52.0 | 117 | A soft A. |
| 3:54.0 | 118 | A soft D, an octave higher. The held D goes on under the card. |
| 3:57.0 | 119, beat 3 | Everything fades with the fold (3:57.6). |
| 3:58.0 | 120 | Digital silence from here to the end. |

## 5. Loudness

Integrated loudness -16.2 LUFS (ITU-R BS.1770-4, both gates). Loudness range 16.2 LU. Loudest three seconds: -10.2 LUFS. True peak -2.41 dBTP, sample peak -2.70 dBFS.

Loudness of each scene and of each stem inside it, in LUFS (the whole scene measured without a gate, so quiet scenes can be compared). A dash means the stem is silent there.

| Scene | Film time | Loudness | True peak, dBTP | pulse | perc | bass | strings | pluck |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Silence, then a voice | 0:00.0 to 0:08.0 | -33.1 | -14.0 | - | - | -43.0 | -33.5 | - |
| 2 The problem | 0:08.0 to 0:26.0 | -19.7 | -2.7 | -22.6 | -24.3 | -29.9 | -39.4 | -40.8 |
| 3 The reveal | 0:26.0 to 0:36.0 | -16.6 | -3.0 | -33.7 | -33.2 | -25.9 | -20.0 | -21.0 |
| 4 Listen | 0:36.0 to 1:16.0 | -22.0 | -4.5 | -33.9 | -40.2 | -29.4 | -26.0 | -26.7 |
| 5 Heritage words | 1:16.0 to 1:38.0 | -17.0 | -2.6 | -29.5 | -25.7 | -22.3 | -25.2 | -21.8 |
| 6 The stall | 1:38.0 to 2:10.0 | -16.1 | -2.5 | -30.3 | -24.8 | -22.2 | -21.2 | -22.2 |
| 7 The Majlis | 2:10.0 to 2:40.0 | -13.9 | -2.4 | -28.5 | -22.7 | -20.6 | -17.6 | -22.0 |
| 8 Everything else | 2:40.0 to 2:56.0 | -11.5 | -2.6 | -29.5 | -22.4 | -18.3 | -14.3 | -19.4 |
| 9 The proof | 2:56.0 to 3:24.0 | -25.1 | -9.4 | -33.2 | - | -34.5 | -26.4 | - |
| 10 Who gains | 3:24.0 to 3:42.0 | -18.8 | -4.1 | -37.1 | -37.4 | -29.0 | -23.0 | -22.0 |
| 11 The end | 3:42.0 to 4:00.0 | -24.4 | -5.4 | - | - | -34.1 | -28.2 | -27.8 |

Scene 8 is the loudest. The calm scenes sit far below it: scene 4 by 10.5 dB and scene 9 by 13.6 dB.

## 6. The music under the voices

The film asks that the music ducks under every Emirati voice, so that each word is clear. From this version the music does that itself, and the film's mix no longer turns the whole music down. The table is measured on the finished file: the loudest three seconds of music while each voice speaks, against a voice at -17 LUFS. That is a round figure for the voices in the film's mix before its master gain, not a measurement: the voice files are in the film's mix, and its own mix check (`film/scripts/mixcheck.py`) measures the real voices against this music. The two columns in dB RMS are in that check's own measure, and in the measure of the film's review, so the figures can be compared. The times of the voices come from the film's cue sheet.

| Voice | Film time | Asked, LU | Under the voice between 250 Hz and 5 kHz, LU | Under the voice, whole range, LU | Music over the whole voice, dB RMS | Quietest second of music, dB RMS | Depth of the dip | Share of the depth below 200 Hz |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Scene 1: the first voice, alone | 0:02.0 to 0:06.55 | - | 53.3 | 32.8 | -51.6 | -200.0 | - | - |
| Scene 2: the one word again | 0:10.0 to 0:10.8 | 26 | 26.8 | 21.5 | -40.3 | - | 1.15 | 1.00 |
| Scene 4: the two Mixat voices, as the app heard them | 0:44.79 to 0:57.39 | 26 | 26.8 | 11.1 | -29.2 | -30.3 | 1.20 | 0.04 |
| Scene 5: the story's first line, a computer voice | 1:21.33 to 1:23.94 | 20 | 20.9 | 11.2 | -29.0 | -29.6 | 1.20 | 0.64 |
| Scene 6: the stall owner's first line, a computer voice | 1:42.0 to 1:45.75 | 20 | 21.0 | 9.5 | -27.7 | -30.3 | 1.57 | 0.49 |
| Scene 6: the card's own sound on the visitor's phone, a computer voice | 2:00.41 to 2:09.81 | 20 | 21.1 | 9.5 | -27.9 | -30.3 | 1.68 | 0.51 |
| Scene 7: the room's speaker: the two Mixat clips fed to the host's microphone | 2:13.15 to 2:18.2 | 20 | 21.0 | 8.3 | -26.5 | -30.3 | 1.45 | 0.51 |

How the dip works. Each stem is taken apart into three: what lies below 200 Hz, the band that speech needs (250 Hz to 5 kHz) and the rest. Each stem gives way by its own amount, and most in the band. At a depth of 1 that is, in dB inside the band and outside it: strings -16 and -10, pluck -16 and -10, perc -9 and -7, pulse -7 and -6, bass -12 and -12. So the strings and the plucked string step back most, and the drums, the pulse and the bass keep the beat going under the words. What lies below 200 Hz follows the second figure only by a share of the depth (the last column). It carries little of what makes words clear, and it keeps the music from falling into a hole.

How deep it goes. The depth is not a setting. For each voice the score dips the five stems on trial, adds them up and measures the loudest three seconds in the band, and it keeps the smallest depth that leaves the margin asked for, with 2 dB to spare for the master gain. A voice that runs across a change in the music is cut there and each part finds its own depth, which is why some voices show two depths. Quiet music is turned down little and loud music more. Then each part finds the largest share of its depth that the low end can follow while no second of the music falls under -31.5 dB RMS before mastering. The band is measured again with that low end, and the two searches take turns until both hold.

What that costs. The floor lives mostly below 200 Hz, and a phone or laptop speaker plays little of that, so on such a speaker the music under a voice is quieter than these figures say. Over the whole range, low end included, the music sits less far under a voice than in the band, as the column "Under the voice, whole range" shows. The smallest of those figures belongs to the busiest music.

How it moves. The dip takes 0.5 s and is complete 50 ms before the voice starts. It holds for 100 ms after the voice ends and takes 1 s to come back. Voices less than 2 s apart are treated as one, so the music does not pump between them.

A voice marked with a dash is left to the score. The first voice speaks into the silence of bars 1 and 2 and then over the low tone as it starts to grow.

One hit is let through. At 2:10.0 no voice speaks, so the drums lose their dip for 1 s and the hit lands in the clear.

One hit opens below 200 Hz only. At 2:18.0 a voice is speaking, so the drums keep their dip there, except for their deep body: the hit lands and the words stay clear.

Two yardsticks from outside, for comparison only:

- Broadcast practice. The paper "Speech Loudness in Broadcasting and Streaming" (Torcoli and others, https://arxiv.org/abs/2405.17364) reports that the UK's Digital Production Partnership and older Netflix guidance recommend that speech is at least 4 LU louder than what plays behind it.
- Accessibility. WCAG 2.1, success criterion 1.4.7 (level AAA, https://www.w3.org/WAI/WCAG21/Understanding/low-or-no-background-audio.html), asks for background sounds at least 20 dB lower than the speech in recordings that are mainly speech. A film with music is not such a recording, but it shows which way is kinder to a listener who hears less well.

## 7. Tone balance

Share of the energy of each scene in each band, in dB (0 would be all of it). Read down a column to see a band change through the film.

| Scene | under 30 Hz | 30 to 60 Hz | 60 to 150 Hz | 150 to 300 Hz | 300 to 1k Hz | 1k to 2k Hz | 2k to 5k Hz | 5k to 10k Hz | over 10k Hz |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | -61.3 | -92.7 | -0.0 | -32.6 | -30.5 | -39.9 | -45.9 | -57.4 | -74.4 |
| 2 | -34.3 | -6.9 | -3.1 | -7.3 | -9.7 | -21.0 | -21.9 | -32.6 | -39.0 |
| 3 | -57.4 | -8.9 | -8.8 | -8.2 | -2.9 | -12.1 | -19.5 | -24.8 | -35.6 |
| 4 | -52.4 | -12.6 | -4.5 | -8.1 | -4.2 | -13.6 | -22.7 | -24.4 | -32.8 |
| 5 | -42.9 | -9.9 | -3.6 | -9.0 | -5.3 | -14.8 | -23.6 | -23.1 | -30.0 |
| 6 | -43.5 | -10.6 | -4.1 | -10.2 | -4.4 | -12.8 | -20.2 | -23.5 | -30.9 |
| 7 | -44.3 | -9.7 | -4.4 | -9.7 | -4.5 | -13.3 | -17.6 | -21.3 | -28.5 |
| 8 | -45.1 | -10.5 | -5.1 | -9.5 | -4.1 | -11.9 | -16.1 | -23.8 | -31.7 |
| 9 | -50.5 | -11.3 | -4.0 | -5.4 | -6.5 | -24.7 | -31.1 | -18.7 | -28.8 |
| 10 | -59.8 | -11.2 | -7.1 | -9.2 | -2.8 | -10.8 | -21.0 | -34.4 | -50.7 |
| 11 | -61.5 | -38.0 | -3.8 | -4.5 | -6.6 | -20.4 | -28.2 | -40.5 | -57.3 |
| whole film | -43.3 | -10.2 | -4.6 | -8.8 | -4.5 | -13.0 | -18.4 | -22.5 | -30.7 |

The loudest scene (8) in thirds of an octave from 1 to 10 kHz, in dBFS: 1,000 Hz -32.0, 1,260 Hz -28.8, 1,587 Hz -32.1, 2,000 Hz -35.7, 2,520 Hz -34.0, 3,175 Hz -36.7, 4,000 Hz -40.8, 5,040 Hz -41.2, 6,350 Hz -42.2, 8,000 Hz -43.4, 10,079 Hz -45.2. No band stands more than 3.2 dB above the two beside it. A harsh resonance would show as one band standing well clear of its neighbours.

Over the whole of scene 4 the music holds -27.5 dBFS between 300 Hz and 3 kHz, the band a voice needs. In the peak scene it holds -16.7 dBFS there. Below 30 Hz the whole film holds -62.3 dBFS against -19.0 dBFS for all of it.

### On small speakers

A laptop plays little below about 180 Hz and a phone little below about 400 Hz. The table shows how much quieter each scene becomes through a stand-in for each of them (a plain high pass at that frequency), in dB of loudness. 0 would mean that nothing is lost. Real speakers differ from the stand-ins and from each other, so this compares scenes and versions. It does not forecast one device.

| Scene | On a laptop, dB | On a phone, dB |
| --- | --- | --- |
| 1 Silence, then a voice | -1.6 | -5.4 |
| 2 The problem | -3.5 | -6.9 |
| 3 The reveal | -1.0 | -3.0 |
| 4 Listen | -1.7 | -4.0 |
| 5 Heritage words | -2.4 | -4.7 |
| 6 The stall | -2.0 | -3.9 |
| 7 The Majlis | -1.8 | -3.2 |
| 8 Everything else | -1.5 | -3.0 |
| 9 The proof | -2.3 | -5.8 |
| 10 Who gains | -1.0 | -2.9 |
| 11 The end | -1.6 | -5.4 |
| whole film | -1.8 | -3.6 |

The three example films, measured the same way over their whole length, lose 0.9, 1.9, 3.1 dB on the laptop stand-in and 1.6, 3.3, 5.5 dB on the phone stand-in.

The big landings of the music are the sounds that depend most on a low hit. Over the first 150 ms of each:

| Film time | What lands | On a laptop, dB | On a phone, dB |
| --- | --- | --- | --- |
| 0:08.0 | The pulse arrives with a low hit | -6.1 | -10.5 |
| 0:22.0 | The number lands | -4.9 | -10.1 |
| 2:18.0 | The room opens | -9.4 | -17.4 |
| 2:51.0 | The last big hit | -2.2 | -5.1 |

## 8. Stereo

| Scene | Correlation of left and right | Side against mid, dB |
| --- | --- | --- |
| 1 Silence, then a voice | 0.89 | -12.3 |
| 2 The problem | 0.97 | -17.8 |
| 3 The reveal | 0.75 | -8.5 |
| 4 Listen | 0.80 | -9.4 |
| 5 Heritage words | 0.91 | -13.0 |
| 6 The stall | 0.87 | -11.6 |
| 7 The Majlis | 0.83 | -10.4 |
| 8 Everything else | 0.78 | -9.1 |
| 9 The proof | 0.78 | -9.0 |
| 10 Who gains | 0.76 | -8.7 |
| 11 The end | 0.75 | -8.4 |

Correlation 1 is mono and 0 is two unrelated channels. The lowest scene reads 0.75. Below 150 Hz, where the bass, the low drum and the low hits are, left and right read 0.99: the low end is in the centre, so it keeps its weight on a single speaker.

## 9. Timing, silence and clean edges

| Stretch | Drum and pulse onsets found | Furthest from a sixteenth note line, ms | Mean distance, ms |
| --- | --- | --- | --- |
| scene 2 | 71 | 1.0 | -0.026 |
| scenes 5 to 8 | 424 | 1.0 | -0.038 |
| last 8 bars of scene 8 | 46 | 1.0 | -0.109 |

The onsets are found in the rendered audio by a detector that works in steps of 1 ms, so 1.0 ms is the smallest distance it can report. In the score itself every drum and pulse event starts on a sixteenth note line to the sample (a test checks this). One sixteenth note is 6,000 samples and one bar is 96,000.

Silence: the file is digital zero up to bar 3 (0:04.0). In the two seconds before 3:58.0, while the music fades with the fold, the highest sample is at -18 dBFS, and from 3:58.0 every sample is zero.

Clean edges: nothing in the music is looped. The largest jump from one sample to the next in the whole file is 0.44 of full scale at 2:37.75. That point is 2.0 ms after a sixteenth note line, inside the attack of the drum stroke that starts there. A click would be a jump of that size away from any stroke.

## 10. Mastering

The five stems are mixed and one gain curve is applied to all of them, so the stems still add up to the mix exactly. The curve has three parts. A fixed gain of +1.22 dB reaches the loudness. The tallest peaks of the mix are then rounded off, as a tape machine would: at most 3.4 dB, at 2:40.8, and by 1 dB or more for 0.012 s of the 240. Last, a limiter turns the whole mix down for a moment when a peak would still pass the ceiling. Its deepest cut is 2.8 dB, at 2:40.8. It cuts by 1 dB or more for 4.82 s and by 2 dB or more for 0.76 s.

| Scene | Limiter's deepest cut, dB | Seconds cut by 1 dB or more | Rounding at its most, dB |
| --- | --- | --- | --- |
| 1 | 0.0 | 0.00 | 0.0 |
| 2 | 1.9 | 0.09 | 1.1 |
| 3 | 0.0 | 0.00 | 0.1 |
| 4 | 0.0 | 0.00 | 0.0 |
| 5 | 1.8 | 0.19 | 1.0 |
| 6 | 2.5 | 0.89 | 2.0 |
| 7 | 2.5 | 1.12 | 2.2 |
| 8 | 2.8 | 2.53 | 3.4 |
| 9 | 0.0 | 0.00 | 0.0 |
| 10 | 0.0 | 0.00 | 0.0 |
| 11 | 0.0 | 0.00 | 0.0 |

Before the mix, three stems have a soft ceiling of their own. A peak below half of the ceiling passes untouched, and a taller one is bent towards it. This is what keeps the limiter's work small: a drum hit keeps its shape, where a limiter would pull the whole mix down with it.

| Stem | Ceiling, dBFS | Tallest peak before, dBFS | Tallest peak after, dBFS | Seconds above half the ceiling |
| --- | --- | --- | --- | --- |
| pulse | -5.2 | -0.2 | -5.2 | 0.22 |
| perc | -4.2 | -2.3 | -4.6 | 0.31 |
| pluck | -5.0 | -3.7 | -5.6 | 0.72 |

These stem figures are taken before the fixed gain above, so in the finished file they sit that much higher.

## 11. Known issues in this version

- Over the whole range, low end included, the music sits less far under a voice than in the band that speech needs (the two columns of section 6), and less than the 20 dB of the accessibility yardstick. That is the price of the floor. The floor itself lies mostly below 200 Hz, which a phone or laptop speaker plays little of, so on such a speaker the music under a voice is quieter than the floor figures say.
- The margins are counted against a voice at -17 LUFS, a round figure for the voices in the film's mix. No voice file was available here, so the margin was not measured against the real voices: the film's own mix check does that and has the last word. A voice that is quieter than that figure, or quieter in places, has less room there.
- The calm scenes are darker than the three example films: they hold less of their energy between 2 and 5 kHz (the table in section 7 against the -12 to -18 dB of the examples). That is the warm sound the brief asks for, but on a phone speaker it may read as soft. One setting brightens the strings and the plucked string.
- On a phone speaker the low end is still the weakest part of the music. Scene 2 loses the most there (the first table under "On small speakers" in section 7): its weight is in the low hits and the thumps, and what a phone plays of it is mainly the tick of the muted string and the clicks. The first instant of a big landing loses more than any whole scene (the second table). The hits were rebuilt and lose less than they did, but a deep hit cannot be made to sound deep on a phone.
- In the loud scenes the drums read about 8 to 10 LU under the strings (the table in section 5). That is by design, but whether the drums are present enough on small speakers can only be judged by ear. One number for each scene changes it.

## 12. What could not be checked

- Nobody has listened to any of this. Every statement in this report is a measurement or a picture. Whether the music is pleasant, whether the motif is memorable and whether the instruments sound natural can only be judged by ear. Parth must listen to it.
- The balance between the instruments is set by loudness numbers and by the size of the drum strokes. A listener may still want a stem louder or quieter. Each stem's level in each scene is one number in the score, so that is a quick change.
- The music was measured alone. How it sits with the voices and the designed sounds in the film's final mix is checked on the film.
- Whether the dip under a voice sounds natural, or can be heard as the music moving away, was not judged. The meters only show how far it goes and how fast.
- Playback on real phone and laptop speakers was not tried. The small speaker figures of section 7 come from a plain filter that stands in for such a speaker. A real one also distorts when it is driven hard, and one model differs from the next.
- The three example films were measured for loudness, tone balance and their loss on the same two stand-ins only, to set the yardsticks. Nothing of their sound is in this film.

## 13. Choices made without asking

| Choice | Why |
| --- | --- |
| The music is composed and synthesised in code. Nothing is sampled, recorded or licensed. | The licence is clean (it is original work), every beat is on the grid at sample accuracy, and any change renders in about a minute. |
| D minor, four chords (D minor, B flat, F, C) and one short motif in a three, three, two rhythm. | One idea that the viewer can recognise when it returns in scenes 3, 4, 5, 6, 7, 8 and 10. |
| The light regional colour is a frame drum pattern and a plucked string that touches E flat on its way down to D. | The brief asks for a light regional feel. It is new music and no file or note calls it the traditional music of any place. |
| In scene 2 the thread rings on D for the word as it was said and on E flat for the word as it was misheard. | The two words differ by one letter, and the two notes by one step. E flat is the same note that the motif touches later on its way home to D. |
| Inside the band that speech needs (250 Hz to 5 kHz), the music sits at least 20 LU under every voice, and 26 LU under the two voices that are people speaking Emirati Arabic over music: the one word of scene 2 and the live take of scene 4. | The film asks that each word of an Emirati voice is clear, and what makes a word clear lies in that band. 20 LU there is the 20 dB of the accessibility yardstick in section 6, for every voice; the two Emirati voices get more, because the film is about hearing them. A voice cue of the film's cue sheet can ask for its own figure. |
| Under a voice the music keeps part of its low end, below 200 Hz, so that no second of it falls under -31.5 dB RMS before mastering. | The film's review asked that the music never drops into a hole while someone speaks, in a measure of the plain level of each second. Holding that level in the band would take the room the words need. Below 200 Hz a voice carries little of what makes its words clear, so the floor is held there, and only as far as it needs. Over the whole range the margin under a voice is therefore smaller than in the band (section 6). |
| The dip is by band and by stem, not one fader on the whole music. | A voice needs the band from 250 Hz to 5 kHz. The strings and the plucked string live there and step back most. The drums and the bass keep the beat, so the film does not lose its drive each time someone speaks. |
| The score follows the times in the film's scene code where they differ from the storyboard: the room opens at 2:18.0 and the three phones come at 2:25.0. | The director confirmed that the code is final over the storyboard. The three moments that follow the picture are three numbers at the top of the score, so a change renders in about a minute. |
| A clap marks each of the three languages as it is named in scene 7. | The names appear on beat 4 and on beats 2 and 4 of the next bar, which is where a clap falls in this rhythm anyway. |
| In the loud scenes the drums and the pulse are set by the size of their strokes, not by a loudness number. | A stroke that is too tall is cut by the limiter, and the whole mix dips with it. Sized to fit, a hit keeps its shape. The drums read quieter than the strings on a loudness meter because a stroke is short, not because it is small. |
| The low hits, the stamp and the tap each carry a second, higher layer, and the pad of the two scenes without a voice (9 and the end) is held an octave higher as well. | Most of a deep sound lies below what a laptop or a phone speaker can play, and the film will be watched on both. So each of these sounds has a part that such a speaker plays: two smaller skins above the large one, the knock of the stamp's handle, the ring of the glass, the upper octave of the pad. On a full speaker the deep part still leads. Under a voice (scene 4) the pad stays low and dark. |
| The pad of scene 9 starts to grow two seconds before the scene. | The tail of the last hit has gone by 2:56.0, as asked. Without the early pad the music would fall silent for a second there, and the film asks for silence only at its start and its end. The pad holds the same two notes as the hit, so it reads as the tail going on. |
| The end mirrors the start: the music is silent for the first four seconds and for the last two, and the low tone that opens the film is the last thing to fade. | The film asks for true silence twice, in its first seconds and in its last. The card stands still for ten seconds so that its code can be read, and the held D keeps it from standing in silence. |
| The full mix is mastered to about -16 LUFS with the true peak under -2 dB, as the sound brief asks, not to the film's final -14 LUFS. | The film's final loudness is set on the finished mix with the voices and the designed sounds in it. |
| 35 designed sounds were delivered, two more than asked: two low thread plucks (D3 and A3). | A lower pluck suits a dark ground. All plucks are in D minor, so any of them fits the music at any point. |
| Each stem carries its own echo and room. | The stems add up to the full mix exactly, so the director can rebalance or duck one stem without the sound of the others changing. |

## 14. The designed sounds

Each is 48 kHz, 24 bit, stereo, peaks at -6 dBFS and starts within 5 ms of its first sample. "Loudest at" is the point to put on the cut or the landing. The loudness is that of the loudest 0.4 s of the sound (of all of it, if it is shorter). The last two columns say how much of that loudness the laptop and the phone stand-in of section 7 take away.

| File | Length, s | Peak, dBFS | Loudest at, s | First sound, ms | Loudness, LUFS | On a laptop, dB | On a phone, dB | What it is |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `thread-pluck-01.wav` | 1.792 | -6.00 | 0.007 | 0.06 | -14.1 | -0.4 | -4.2 | One plucked string on D4, dry and warm: the thread being touched. |
| `thread-pluck-02.wav` | 1.619 | -6.00 | 0.007 | 0.04 | -14.9 | -0.2 | -2.7 | One plucked string on F4, dry and warm: the thread being touched. |
| `thread-pluck-03.wav` | 1.505 | -6.00 | 0.006 | 0.04 | -15.3 | -0.1 | -1.9 | One plucked string on G4, dry and warm: the thread being touched. |
| `thread-pluck-04.wav` | 1.394 | -6.00 | 0.007 | 0.04 | -15.7 | -0.1 | -1.3 | One plucked string on A4, dry and warm: the thread being touched. |
| `thread-pluck-05.wav` | 1.238 | -6.00 | 0.007 | 0.04 | -16.1 | 0.0 | -0.7 | One plucked string on C5, dry and warm: the thread being touched. |
| `thread-pluck-06.wav` | 1.145 | -6.00 | 0.006 | 0.04 | -16.1 | 0.0 | -0.5 | One plucked string on D5, dry and warm: the thread being touched. |
| `thread-pluck-low-01.wav` | 2.373 | -6.00 | 0.024 | 0.06 | -14.7 | -2.1 | -7.5 | Extra: the same plucked string an octave lower, on D3. |
| `thread-pluck-low-02.wav` | 2.064 | -6.00 | 0.005 | 0.04 | -13.8 | -1.2 | -6.5 | Extra: the same plucked string an octave lower, on A3. |
| `weave-tick-01.wav` | 0.078 | -6.00 | 0.005 | 0.04 | -23.5 | 0.0 | -0.1 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-02.wav` | 0.078 | -6.00 | 0.005 | 0.04 | -22.9 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-03.wav` | 0.078 | -6.00 | 0.005 | 0.04 | -22.8 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-04.wav` | 0.078 | -6.00 | 0.005 | 0.04 | -23.4 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-05.wav` | 0.078 | -6.00 | 0.005 | 0.02 | -23.2 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-06.wav` | 0.078 | -6.00 | 0.005 | 0.04 | -22.5 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-07.wav` | 0.079 | -6.00 | 0.005 | 0.04 | -23.1 | 0.0 | -0.1 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-08.wav` | 0.078 | -6.00 | 0.005 | 0.02 | -22.8 | 0.0 | 0.0 | A very soft, short tick, like a shuttle or a needle. |
| `stamp-01.wav` | 0.471 | -6.00 | 0.005 | 0.04 | -18.1 | -5.4 | -9.1 | A soft, low rubber stamp on paper. |
| `stamp-02.wav` | 0.473 | -6.00 | 0.005 | 0.02 | -18.6 | -6.4 | -9.5 | A soft, low rubber stamp on paper. |
| `paper-slide-01.wav` | 1.200 | -6.00 | 0.703 | 2.90 | -14.4 | 0.0 | 0.0 | A sheet sliding out of a printer. Its soft landing starts at 1.07 s. |
| `paper-slide-02.wav` | 1.260 | -6.00 | 0.944 | 3.60 | -15.0 | 0.0 | 0.0 | A sheet sliding out of a printer. Its soft landing starts at 1.13 s. |
| `low-hit-01.wav` | 0.898 | -6.00 | 0.015 | 0.04 | -16.2 | -5.6 | -10.0 | A deep, short hit for a big number, small. |
| `low-hit-02.wav` | 1.398 | -6.00 | 0.007 | 0.04 | -15.4 | -6.7 | -10.9 | A deep, short hit for a big number, medium. |
| `low-hit-03.wav` | 2.198 | -6.00 | 0.005 | 0.04 | -15.2 | -6.6 | -11.2 | A deep, short hit for a big number, large. |
| `whoosh-01.wav` | 0.300 | -6.00 | 0.238 | 1.67 | -18.9 | 0.0 | 0.0 | A soft move of air for a camera whip, 0.30 s, loudest at 0.245 s. Place it so that point meets the cut. |
| `whoosh-02.wav` | 0.450 | -6.00 | 0.361 | 1.96 | -18.5 | 0.0 | 0.0 | A soft move of air for a camera whip, 0.45 s, loudest at 0.375 s. Place it so that point meets the cut. |
| `whoosh-03.wav` | 0.600 | -6.00 | 0.465 | 1.06 | -16.5 | 0.0 | 0.0 | A soft move of air for a camera whip, 0.60 s, loudest at 0.500 s. Place it so that point meets the cut. |
| `whoosh-04.wav` | 0.800 | -6.00 | 0.659 | 1.19 | -16.2 | 0.0 | 0.0 | A soft move of air for a camera whip, 0.80 s, loudest at 0.670 s. Place it so that point meets the cut. |
| `whoosh-05.wav` | 1.000 | -6.00 | 0.817 | 1.21 | -14.6 | 0.0 | 0.0 | A soft move of air for a camera whip, 1.00 s, loudest at 0.840 s. Place it so that point meets the cut. |
| `rise-2s.wav` | 2.000 | -6.00 | 1.992 | 2.52 | -13.3 | -0.3 | -2.2 | A gentle rise over 2 s (1 bar) that ends on its last sample. Place its end on the hit it leads to. |
| `rise-4s.wav` | 4.000 | -6.00 | 3.943 | 3.33 | -13.2 | -0.2 | -1.3 | A gentle rise over 4 s (2 bars) that ends on its last sample. Place its end on the hit it leads to. |
| `split-01.wav` | 1.100 | -6.00 | 0.033 | 0.02 | -15.7 | 0.0 | 0.0 | A clean crack and a short shimmer: a frame splits. |
| `tap-01.wav` | 0.138 | -6.00 | 0.006 | 0.06 | -23.2 | -1.6 | -3.7 | A soft finger tap on glass. |
| `tap-02.wav` | 0.143 | -6.00 | 0.006 | 0.06 | -20.9 | -2.1 | -4.1 | A soft finger tap on glass. |
| `open-01.wav` | 0.700 | -6.00 | 0.502 | 2.65 | -12.3 | -0.4 | -4.6 | The diamond opening: a soft two note swell, D then A, 0.7 s. |
| `fold-01.wav` | 0.400 | -6.00 | 0.014 | 0.33 | -17.9 | -0.2 | -2.6 | The diamond folding shut: the same two notes falling, 0.4 s. |

## 15. Pictures

One picture for each scene: the level on top and the spectrum below, with a line at every bar. Low notes are at the bottom, bright sounds at the top.

![The whole film](report/music-v2-whole-film.png)

![Scene 1: Silence, then a voice](report/music-v2-scene-01.png)

![Scene 2: The problem](report/music-v2-scene-02.png)

![Scene 3: The reveal](report/music-v2-scene-03.png)

![Scene 4: Listen](report/music-v2-scene-04.png)

![Scene 5: Heritage words](report/music-v2-scene-05.png)

![Scene 6: The stall](report/music-v2-scene-06.png)

![Scene 7: The Majlis](report/music-v2-scene-07.png)

![Scene 8: Everything else](report/music-v2-scene-08.png)

![Scene 9: The proof](report/music-v2-scene-09.png)

![Scene 10: Who gains](report/music-v2-scene-10.png)

![Scene 11: The end](report/music-v2-scene-11.png)
