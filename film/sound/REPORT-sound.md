# Sound report: music v1 and the designed sounds

Everything below was measured from the files as they were delivered, by the scripts in `film/sound` on the branch `film/launch`. The report is written by `rawi_sound/report.py` from those measurements, so its numbers cannot drift from the files.

**Nobody has listened to this music or to these sounds.** They were built and checked by measurement only. Section 10 says what that leaves open.

## 1. What was asked and what was measured

| Asked for | Measured | Result |
| --- | --- | --- |
| Exactly 240.000 s, 48 kHz, 24 bit, stereo | 11,520,000 samples, 240.000 s, 48,000 Hz, PCM_24, 2 channels | met |
| About -16 LUFS integrated | -16.2 LUFS on this project's meter, -16.2 LUFS on ffmpeg's | met |
| True peak under -2 dB | -2.55 dBTP on this project's meter, -2.5 on ffmpeg's | met |
| The five stems add up to the full mix | The sum of the five stem files equals the full mix file in every sample (largest difference 0 steps of 24 bit) | met |
| True silence in bars 1 and 2 (0:00 to 0:04) | Every sample is zero. The first sample that is not zero is at 0:04.02 | met |
| The last note has died by 3:56.0 and the file is digital zero from 3:58.0 | The last sample that is not zero is at 3:54.46. Every sample from 3:56.0 to 4:00.0 is zero | met |
| 120 beats a minute, every hit on the grid | Tempo read back from the audio: 120.00 (scene 2), 120.00 (scenes 5 to 8). Of 70 and 456 drum and pulse onsets found, the furthest from a sixteenth note line is 1.0 ms, which is the step of the detector (1 ms) | met |
| No sub rumble under 30 Hz (this project's yardstick: at least 30 dB below the level of each scene) | The most is in scene 2, where what lies under 30 Hz is 27.4 dB below the level of the scene. For the whole film it is 36.2 dB below | NOT MET |
| No harsh build-up from 2 to 5 kHz | That band holds between -27.6 and -17.5 dB of the energy of each scene. The three example films hold -12 to -18 dB there, so this music is no sharper than they are | met |
| Stereo that also works on one speaker | Correlation of left and right: 0.84 for the whole film, 0.67 in the widest scene (1 is mono, 0 is unrelated, below 0 would cancel on one speaker) | met |
| No clicks | Nothing is looped, so there are no loop points. The check that every placed sound starts and ends at zero was added after this version was rendered (see section 9) | met for loops, edges not measured |

## 2. The files

All in the project files under `film/sound/`. Music v1:

- `music-v1-full.wav`
- `music-v1-stem-pulse.wav`
- `music-v1-stem-perc.wav`
- `music-v1-stem-bass.wav`
- `music-v1-stem-strings.wav`
- `music-v1-stem-pluck.wav`

Each is exactly 240.000 s (11,520,000 samples), 48 kHz, 24 bit, stereo. The stems carry their own echo and room, so they add up to the full mix exactly. What is in each stem:

| Stem | What it holds |
| --- | --- |
| pulse | The muted string that ticks on the beat, the soft thumps and the clicks of scene 2. |
| perc | The hand drum, shaker, jingles, claps, the low hits and the rises. |
| bass | The bass and the very low tone of the opening. |
| strings | The string chords, the string melody, the pad and the air. |
| pluck | The plucked string that carries the motif. |

`sfx/` holds the 35 designed sounds and `sfx-manifest.json`. `report/` holds the pictures. `music-v1-measure.json` and `music-v1-render.json` hold every number of this report.

## 3. What the music does, and when

| Film time | Bar | What happens |
| --- | --- | --- |
| 0:00.0 | 1 | Digital silence. Nothing at all in bars 1 and 2. |
| 0:04.0 | 3 | A very low tone on D (73 Hz) grows out of the silence, far below a voice. |
| 0:08.0 | 5 | The dry pulse arrives: a muted string on every eighth note, a click on every beat and a low hit on the bar line. No melody. |
| 0:10.0 | 6 | A low hit on each bar line from here to bar 12. |
| 0:16.0 | 9 | A bigger hit. The pulse tightens: thumps on every beat, clicks between the beats, and two cold high notes a semitone apart lean in. |
| 0:21.0 | 11, beat 3 | An extra low hit on beat 3 of bars 11 and 12. |
| 0:24.0 | 13 | One bar of drum fill with a rise that is loudest as it lands on bar 14. |
| 0:26.0 | 14 | The rise has stopped. One bowed D leans in while the pieces are pulled into one thread. |
| 0:26.75 | 14, beat 2.5 | The first warm chord lands as the ground opens: a strummed B flat chord with its ninth, strings, bass and a soft low hit. |
| 0:28.0 | 15 | The motif is heard for the first time, over D minor, B flat, F and C. |
| 0:36.0 | 19 | Calm and sparse, to sit far under a speaking voice: a dark pad below the range of speech, a soft pulse on beats 1 and 3, single notes of the motif. |
| 1:10.0 | 36 | The motif gathers again over two bars. |
| 1:14.0 | 38 | Three rising notes and a soft rise lead into the next scene. |
| 1:16.0 | 39 | The groove starts: a light hand drum, bass and the motif in full. |
| 1:24.0 | 43 | The motif's answer. |
| 1:32.0 | 47 | Three bars that climb, with a half bar drum fill at the end of bar 49. |
| 1:38.0 | 50 | A fuller drum pattern. The strings grow. |
| 1:46.0 | 54 | Low strings join. |
| 1:54.0 | 58 | High strings join, the shaker doubles its speed and the motif is doubled an octave lower. |
| 2:02.0 | 62 | The lift: the chords turn to F, C, D minor, B flat, the motif moves higher and claps join on beats 2 and 4. |
| 2:09.0 | 65, beat 3 | A half bar drum fill and a rise into bar 66. |
| 2:10.0 | 66 | The widest sound: full strings carry the motif, with a low hit on the first beat. |
| 2:18.0 | 70 | A fuller drum and short bowed notes that drive the strings. |
| 2:26.0 | 74 | The drum drives on every sixteenth note, jingles join and the plucked string plays tremolo. |
| 2:34.0 | 78 | A three bar build: a growing drum fill and a two bar rise that lands on bar 81. |
| 2:40.0 | 81 | The peak. A low hit on beats 1 and 3 of every bar until bar 88, thumps on beats 2 and 4. |
| 2:55.0 | 88, beat 3 | A half bar drum fill. |
| 2:56.0 | 89 | The last hit, with a long tail. |
| 2:58.0 | 90 | Only a dark pad is left. |
| 3:00.0 | 91 | A slow soft pulse on beats 1 and 3 joins the pad. There is room here for the low hits of the chart. |
| 3:24.0 | 103 | The motif once more, warm and simple, over low strings. |
| 3:32.0 | 107 | The motif's answer. |
| 3:40.0 | 111 | The last phrase falls and touches E flat. |
| 3:42.0 | 112 | It lands on D. The music falls away: one note on D. |
| 3:46.0 | 114 | One note on A. |
| 3:50.0 | 116 | The last low D. It has died before 3:56. |
| 3:56.0 | 119 | Digital silence from here to the end. |

## 4. Loudness

Integrated loudness -16.2 LUFS (ITU-R BS.1770-4, both gates). Loudness range 17.5 LU. Loudest three seconds: -11.9 LUFS. True peak -2.55 dBTP, sample peak -2.70 dBFS.

Loudness of each scene and of each stem inside it, in LUFS (the whole scene measured without a gate, so quiet scenes can be compared). A dash means the stem is silent there.

| Scene | Film time | Loudness | True peak, dBTP | pulse | perc | bass | strings | pluck |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Silence, then a voice | 0:00.0 to 0:08.0 | -47.4 | -32.7 | - | - | -47.4 | - | - |
| 2 The problem | 0:08.0 to 0:26.0 | -22.5 | -3.2 | -25.9 | -26.6 | -33.9 | -44.0 | - |
| 3 The reveal | 0:26.0 to 0:36.0 | -16.8 | -3.4 | -37.4 | -37.2 | -26.0 | -19.9 | -21.2 |
| 4 Listen | 0:36.0 to 1:16.0 | -28.2 | -9.8 | -36.9 | -43.5 | -38.9 | -31.9 | -32.9 |
| 5 Heritage words | 1:16.0 to 1:38.0 | -18.7 | -2.7 | -28.4 | -24.9 | -26.0 | -29.0 | -23.6 |
| 6 The stall | 1:38.0 to 2:10.0 | -16.0 | -2.6 | -27.0 | -22.5 | -24.1 | -22.6 | -21.4 |
| 7 The Majlis | 2:10.0 to 2:40.0 | -13.8 | -2.6 | -26.1 | -21.0 | -23.3 | -18.2 | -20.2 |
| 8 Everything else | 2:40.0 to 2:56.0 | -12.3 | -2.6 | -23.9 | -19.6 | -20.7 | -17.0 | -18.7 |
| 9 The proof | 2:56.0 to 3:24.0 | -25.7 | -2.7 | -37.6 | -35.0 | -39.2 | -27.5 | -32.0 |
| 10 Who gains | 3:24.0 to 3:42.0 | -21.9 | -9.3 | -41.5 | - | -31.9 | -25.9 | -25.0 |
| 11 The end | 3:42.0 to 4:00.0 | -30.3 | -9.0 | - | - | -41.3 | -35.4 | -32.6 |

Scene 8 is the loudest. The calm scenes sit far below it: scene 4 by 15.9 dB and scene 9 by 13.4 dB (scene 9 opens with the last hit of the montage, and is quieter than this number after it).

## 5. Tone balance

Share of the energy of each scene in each band, in dB (0 would be all of it). Read down a column to see a band change through the film.

| Scene | under 30 Hz | 30 to 60 Hz | 60 to 150 Hz | 150 to 300 Hz | 300 to 1k Hz | 1k to 2k Hz | 2k to 5k Hz | 5k to 10k Hz | over 10k Hz |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | -60.7 | -12.0 | -0.3 | -71.5 | -107.7 | -106.1 | -101.6 | -99.5 | -95.1 |
| 2 | -27.3 | -7.5 | -2.6 | -7.4 | -10.9 | -22.7 | -23.4 | -33.7 | -40.6 |
| 3 | -45.5 | -9.5 | -8.9 | -8.1 | -2.8 | -12.1 | -19.3 | -24.6 | -35.4 |
| 4 | -44.6 | -11.8 | -4.0 | -5.7 | -6.4 | -15.6 | -27.6 | -20.5 | -29.7 |
| 5 | -35.3 | -10.4 | -3.3 | -9.7 | -5.6 | -13.8 | -23.7 | -23.1 | -30.1 |
| 6 | -36.5 | -11.3 | -3.8 | -9.5 | -4.8 | -13.2 | -21.0 | -23.1 | -30.4 |
| 7 | -37.2 | -11.9 | -4.8 | -9.5 | -3.9 | -12.4 | -17.5 | -22.6 | -29.2 |
| 8 | -36.4 | -9.1 | -5.0 | -9.7 | -4.2 | -12.9 | -17.5 | -23.4 | -29.2 |
| 9 | -44.9 | -11.4 | -3.4 | -5.8 | -7.7 | -17.3 | -22.6 | -19.7 | -29.9 |
| 10 | -51.4 | -11.7 | -7.7 | -7.8 | -2.8 | -11.5 | -21.4 | -34.5 | -50.9 |
| 11 | -51.1 | -33.8 | -3.2 | -4.6 | -8.0 | -18.8 | -24.4 | -36.4 | -53.3 |
| whole film | -36.2 | -10.3 | -4.6 | -9.0 | -4.4 | -13.1 | -18.7 | -22.2 | -30.0 |

The loudest scene (8) in thirds of an octave from 1 to 10 kHz, in dBFS: 1,000 Hz -32.3, 1,260 Hz -31.2, 1,587 Hz -33.9, 2,000 Hz -37.5, 2,520 Hz -36.2, 3,175 Hz -38.7, 4,000 Hz -43.0, 5,040 Hz -42.8, 6,350 Hz -42.2, 8,000 Hz -42.6, 10,079 Hz -43.7. No band stands more than 1.9 dB above the two beside it. A harsh resonance would show as one band standing well clear of its neighbours.

Under the speaking voice in scene 4 the music holds -35.9 dBFS between 300 Hz and 3 kHz, the band a voice needs. In the peak scene it holds -17.6 dBFS there. Below 30 Hz the whole film holds -56.0 dBFS against -19.8 dBFS for all of it.

## 6. Stereo

| Scene | Correlation of left and right | Side against mid, dB |
| --- | --- | --- |
| 1 Silence, then a voice | 1.00 | - |
| 2 The problem | 0.97 | -18.6 |
| 3 The reveal | 0.74 | -8.2 |
| 4 Listen | 0.81 | -9.7 |
| 5 Heritage words | 0.92 | -13.9 |
| 6 The stall | 0.88 | -12.0 |
| 7 The Majlis | 0.83 | -10.2 |
| 8 Everything else | 0.85 | -10.7 |
| 9 The proof | 0.67 | -7.0 |
| 10 Who gains | 0.75 | -8.5 |
| 11 The end | 0.74 | -8.3 |

Correlation 1 is mono and 0 is two unrelated channels. The lowest scene reads 0.67. Below 150 Hz, where the bass, the low drum and the low hits are, left and right read 0.99: the low end is in the centre, so it keeps its weight on a single speaker.

## 7. Timing, silence and clean edges

| Stretch | Drum and pulse onsets found | Furthest from a sixteenth note line, ms | Mean distance, ms |
| --- | --- | --- | --- |
| scene 2 | 70 | 1.0 | 0.044 |
| scenes 5 to 8 | 456 | 1.0 | -0.068 |
| last 8 bars of scene 8 | 62 | 1.0 | -0.161 |

The onsets are found in the rendered audio by a detector that works in steps of 1 ms, so 1.0 ms is the smallest distance it can report. In the score itself every drum and pulse event starts on a sixteenth note line to the sample (a test checks this). One sixteenth note is 6,000 samples and one bar is 96,000.

Silence: the file is digital zero up to bar 3 (0:04.0). In the two seconds before 3:56.0 the highest sample is at -129 dBFS, and from 3:56.0 every sample is zero.

Clean edges: nothing in the music is looped. The largest jump from one sample to the next in the whole file is 0.41 of full scale at 2:43.75. That point is 2.0 ms after a sixteenth note line, inside the attack of the drum stroke that starts there. A click would be a jump of that size away from any stroke.

## 8. Mastering

The five stems are mixed, then one gain is applied to all of them: +1.12 dB to reach the loudness, and a limiter that turns the whole mix down for a moment when a peak would pass the ceiling. Its deepest cut is -5.2 dB and it works for 13.2 s of the 240. Because the same gain goes to every stem, the stems still add up to the mix. Before the limiter, the tallest spikes of the drums and the plucked string are rounded off a little, as a tape machine would.

## 9. Known issues in this version

- Scene 2 holds a little more energy under 30 Hz than this project's own yardstick allows. It comes from the short bursts of low noise inside the low hits. It is too quiet and too low to be heard on ordinary speakers, and v2 removes it with a steeper low cut on the drums.
- The four rises (into 0:26.0, 1:16.0, 2:10.0 and 2:40.0) stop at full level on the bar line they lead into. Three of them land under a hit. The one into 0:26.0 lands under a single soft note, on purpose, as a breath before the first warm chord, but its stop may be heard as abrupt. From v2 the last 1.5 ms of every rise is rounded off and a test checks that every sound in the score starts and ends at zero.
- At the loudest hits the limiter turns the mix down more than it should for a moment (section 8 has the number). v2 lowers the tallest peaks before the limiter so that it has less to do.
- Scene 7 opens at its full width at 2:10.0. The storyboard has a real voice from 2:10 and the widest sound at 2:16, so v2 holds the opening back until 2:16.

## 10. What could not be checked

- Nobody has listened to any of this. Every statement in this report is a measurement or a picture. Whether the music is pleasant, whether the motif is memorable and whether the instruments sound natural can only be judged by ear. Parth must listen to it.
- The balance between the instruments is set by loudness numbers. A listener may still want a stem louder or quieter. Each stem's level in each scene is one number in the score, so that is a quick change.
- The music was measured alone. How it sits with the voices and the designed sounds in the film's final mix is checked on the film.
- Playback on phone and laptop speakers was not tried. The meters only show that the tone balance is close to the three example films.
- The three example films were measured for loudness and tone balance only, to set the yardsticks. Nothing of their sound is in this film.

## 11. Choices made without asking

| Choice | Why |
| --- | --- |
| The music is composed and synthesised in code. Nothing is sampled, recorded or licensed. | The licence is clean (it is original work), every beat is on the grid at sample accuracy, and any change renders in under a minute. |
| D minor, four chords (D minor, B flat, F, C) and one short motif in a three, three, two rhythm. | One idea that the viewer can recognise when it returns in scenes 3, 5, 6, 7, 8 and 10. |
| The light regional colour is a frame drum pattern and a plucked string that touches E flat on its way down to D. | The brief asks for a light regional feel. It is new music and no file or note calls it the traditional music of any place. |
| In bar 14 the first warm chord lands at 0:26.75, not at 0:26.0. | The director fixed the picture: the pieces are pulled into one thread from 0:26.0 and the ground opens at 0:26.75. A single bowed note covers the pull and the chord lands with the ground. |
| Scene 4 holds no drums and keeps its notes sparse. It is the quietest scene with music in it (the loudness table has the numbers). | A real voice speaks for most of the scene and every word must be clear. |
| Bar 89 is one last hit with a long tail, not a hard stop. | The storyboard asks for a long tail into the next bar, and the calm scene after it starts softer that way. |
| The full mix is mastered to about -16 LUFS with the true peak under -2 dB, as the sound brief asks, not to the film's final -14 LUFS. | The film's final loudness is set on the finished mix with the voices and the designed sounds in it. |
| 35 designed sounds were delivered, two more than asked: two low thread plucks (D3 and A3). | A lower pluck suits a dark ground. All plucks are in D minor, so any of them fits the music at any point. |
| Each stem carries its own echo and room. | The stems add up to the full mix exactly, so the director can rebalance or duck one stem without the sound of the others changing. |

## 12. The designed sounds

Each is 48 kHz, 24 bit, stereo, peaks at -6 dBFS and starts within 5 ms of its first sample. "Loudest at" is the point to put on the cut or the landing.

| File | Length, s | Peak, dBFS | Loudest at, s | First sound, ms | What it is |
| --- | --- | --- | --- | --- | --- |
| `thread-pluck-01.wav` | 1.792 | -6.00 | 0.007 | 0.06 | One plucked string on D4, dry and warm: the thread being touched. |
| `thread-pluck-02.wav` | 1.619 | -6.00 | 0.007 | 0.04 | One plucked string on F4, dry and warm: the thread being touched. |
| `thread-pluck-03.wav` | 1.505 | -6.00 | 0.006 | 0.04 | One plucked string on G4, dry and warm: the thread being touched. |
| `thread-pluck-04.wav` | 1.394 | -6.00 | 0.007 | 0.04 | One plucked string on A4, dry and warm: the thread being touched. |
| `thread-pluck-05.wav` | 1.238 | -6.00 | 0.007 | 0.04 | One plucked string on C5, dry and warm: the thread being touched. |
| `thread-pluck-06.wav` | 1.145 | -6.00 | 0.006 | 0.04 | One plucked string on D5, dry and warm: the thread being touched. |
| `thread-pluck-low-01.wav` | 2.373 | -6.00 | 0.024 | 0.06 | Extra: the same plucked string an octave lower, on D3. |
| `thread-pluck-low-02.wav` | 2.064 | -6.00 | 0.005 | 0.04 | Extra: the same plucked string an octave lower, on A3. |
| `weave-tick-01.wav` | 0.078 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-02.wav` | 0.078 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-03.wav` | 0.078 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-04.wav` | 0.078 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-05.wav` | 0.078 | -6.00 | 0.005 | 0.02 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-06.wav` | 0.078 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-07.wav` | 0.079 | -6.00 | 0.005 | 0.04 | A very soft, short tick, like a shuttle or a needle. |
| `weave-tick-08.wav` | 0.078 | -6.00 | 0.005 | 0.02 | A very soft, short tick, like a shuttle or a needle. |
| `stamp-01.wav` | 0.471 | -6.00 | 0.005 | 0.06 | A soft, low rubber stamp on paper. |
| `stamp-02.wav` | 0.473 | -6.00 | 0.006 | 0.06 | A soft, low rubber stamp on paper. |
| `paper-slide-01.wav` | 1.200 | -6.00 | 0.703 | 2.90 | A sheet sliding out of a printer. Its soft landing starts at 1.07 s. |
| `paper-slide-02.wav` | 1.260 | -6.00 | 0.944 | 3.60 | A sheet sliding out of a printer. Its soft landing starts at 1.13 s. |
| `low-hit-01.wav` | 0.898 | -6.00 | 0.005 | 0.04 | A deep, short hit for a big number, small. |
| `low-hit-02.wav` | 1.398 | -6.00 | 0.005 | 0.04 | A deep, short hit for a big number, medium. |
| `low-hit-03.wav` | 2.198 | -6.00 | 0.006 | 0.04 | A deep, short hit for a big number, large. |
| `whoosh-01.wav` | 0.300 | -6.00 | 0.238 | 1.67 | A soft move of air for a camera whip, 0.30 s, loudest at 0.245 s. Place it so that point meets the cut. |
| `whoosh-02.wav` | 0.450 | -6.00 | 0.361 | 1.96 | A soft move of air for a camera whip, 0.45 s, loudest at 0.375 s. Place it so that point meets the cut. |
| `whoosh-03.wav` | 0.600 | -6.00 | 0.465 | 1.06 | A soft move of air for a camera whip, 0.60 s, loudest at 0.500 s. Place it so that point meets the cut. |
| `whoosh-04.wav` | 0.800 | -6.00 | 0.659 | 1.19 | A soft move of air for a camera whip, 0.80 s, loudest at 0.670 s. Place it so that point meets the cut. |
| `whoosh-05.wav` | 1.000 | -6.00 | 0.817 | 1.21 | A soft move of air for a camera whip, 1.00 s, loudest at 0.840 s. Place it so that point meets the cut. |
| `rise-2s.wav` | 2.000 | -6.00 | 1.992 | 2.52 | A gentle rise over 2 s (1 bar) that ends on its last sample. Place its end on the hit it leads to. |
| `rise-4s.wav` | 4.000 | -6.00 | 3.943 | 3.33 | A gentle rise over 4 s (2 bars) that ends on its last sample. Place its end on the hit it leads to. |
| `split-01.wav` | 1.100 | -6.00 | 0.033 | 0.02 | A clean crack and a short shimmer: a frame splits. |
| `tap-01.wav` | 0.138 | -6.00 | 0.006 | 0.08 | A soft finger tap on glass. |
| `tap-02.wav` | 0.143 | -6.00 | 0.006 | 0.08 | A soft finger tap on glass. |
| `open-01.wav` | 0.700 | -6.00 | 0.502 | 2.65 | The diamond opening: a soft two note swell, D then A, 0.7 s. |
| `fold-01.wav` | 0.400 | -6.00 | 0.014 | 0.33 | The diamond folding shut: the same two notes falling, 0.4 s. |

## 13. Pictures

One picture for each scene: the level on top and the spectrum below, with a line at every bar. Low notes are at the bottom, bright sounds at the top.

![The whole film](report/music-v1-whole-film.png)

![Scene 1: Silence, then a voice](report/music-v1-scene-01.png)

![Scene 2: The problem](report/music-v1-scene-02.png)

![Scene 3: The reveal](report/music-v1-scene-03.png)

![Scene 4: Listen](report/music-v1-scene-04.png)

![Scene 5: Heritage words](report/music-v1-scene-05.png)

![Scene 6: The stall](report/music-v1-scene-06.png)

![Scene 7: The Majlis](report/music-v1-scene-07.png)

![Scene 8: Everything else](report/music-v1-scene-08.png)

![Scene 9: The proof](report/music-v1-scene-09.png)

![Scene 10: Who gains](report/music-v1-scene-10.png)

![Scene 11: The end](report/music-v1-scene-11.png)
