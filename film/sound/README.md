# Rawi launch film: music and designed sounds

Everything in the film's sound apart from the voices is made here, in code.
There are no samples, no recordings and no bought sounds. Every note and every
hit is computed from sine waves and noise by the scripts in this folder. That
keeps the licence simple (the music and the sounds are original) and puts
every beat exactly on the film's grid.

The audio itself is never committed. Rendered files go to the project files
folder `film/sound/`, which the film timeline reads from.

## The grid

The film runs at 120 beats a minute for exactly 4:00.

| Unit | Length | Samples at 48 kHz |
| --- | --- | --- |
| Sixteenth note | 0.125 s | 6,000 |
| Beat | 0.5 s | 24,000 |
| Bar | 2 s | 96,000 |
| The film, 120 bars | 240 s | 11,520,000 |

Bars and beats count from 1, as a musician counts them. Bar 1 beat 1 is
sample 0. `rawi_sound/grid.py` holds these numbers and the scene table.

## Run it

Python 3.11 or newer and uv. ffmpeg is used only as a second loudness meter.

```bash
cd film/sound
uv sync

# The music: the full mix and five stems that add up to it (about a minute).
# With --cues the times of the voices are read from the film's cue sheet.
uv run python -m rawi_sound.render --out out/music --version v2 \
  --cues ../audio/cues.json

# The designed sounds: 35 short files and a manifest
uv run python -m rawi_sound.sfx --out out/sfx

# Measure what was rendered, draw a picture of every scene and write the report
uv run python -m rawi_sound.report --dir out/music --version v2 \
  --pictures out/pictures --sfx out/sfx/sfx-manifest.json --markdown REPORT-sound.md

# Tests
uv run pytest
```

Rendering twice gives the same files bit for bit: every random number comes
from a fixed seed.

## What is in here

| File | What it does |
| --- | --- |
| `rawi_sound/grid.py` | The tempo, the bar and beat positions and the eleven scenes. |
| `rawi_sound/dsp.py` | Filters, fades, panning, the echo, the room and the limiter. |
| `rawi_sound/instruments.py` | The instruments: a plucked string, a hand drum, strings, a pad, a bass, the pulse and the hits. |
| `rawi_sound/music.py` | The score: the chords, the motif, the drum patterns, what plays in each scene, and the dip under the voices. |
| `rawi_sound/render.py` | Masters the five stems together and writes the files. |
| `rawi_sound/sfx.py` | The designed sounds: thread plucks, weave ticks, stamps, paper, low hits, whooshes, rises and more. |
| `rawi_sound/measure.py` | The meters: loudness (ITU-R BS.1770), true peak, spectrum, stereo, onsets against the grid, and what a laptop or a phone speaker would leave of a sound. |
| `rawi_sound/report.py` | Reads the rendered files back and writes the numbers, the pictures and `REPORT-sound.md`. |
| `rawi_sound/notes.py` | The hand written parts of the report: what the music does and when, what changed, known issues, choices. |

## The music in one paragraph

D minor, four chords (D minor, B flat, F, C) and one short plucked motif in a
three, three, two rhythm that a hand drum answers. The film starts in digital
silence, a dry pulse arrives at bar 5, the first warm chord lands in bar 14,
the music stays far under the speaking voice in scene 4, a groove grows from
bar 39 to the peak in bars 81 to 86, one last hit lands at 2:51.0, and the
music falls away to digital silence again at the end. It is warm and modern
with a light regional colour: a frame
drum pattern and a plucked string that touches E flat on its way down to D.
It is new music written for this film and it does not claim to be the
traditional music of any place.

## The music and the voices

The music ducks under every voice by itself, so the film's mix does not have
to turn the whole music down. Each stem gives way by its own amount, and most
between 250 Hz and 5 kHz, the band that speech needs: the strings and the
plucked string step back, the drums and the bass keep the beat. How deep the
dip goes is found by measuring. For each voice the score dips the stems on
trial and keeps the smallest depth that leaves the music's loudest three
seconds in that band 20 LU under the voice, and 26 LU under the two voices
that are people speaking Emirati Arabic over music (the one word of scene 2
and the live take of scene 4).

Under a voice the music never falls into a hole: below 200 Hz it gives way
only by the share of the dip that keeps every second of it at -31.5 dB RMS or
above before mastering (`FLOOR_DB_RMS`). That share is found by measuring too.

The times of the voices come from the film's cue sheet, `film/audio/cues.json`:
every cue there with `"voice": true`. `music.py` holds a copy of them for a
render without the sheet.

## How to change something quickly

- The picture moved: three bar numbers at the top of `music.py` (`FACTS_BAR`,
  `ROOM_BAR`, `LANGUAGES_BAR`) place the return of the motif in scene 4, the
  opening of the room and the three phones in scene 7. The score follows.
- A voice moved: render again with `--cues`. Nothing else is needed.
- More or less room under a voice: `MARGIN_LU` and `MARGIN_BY_SCENE` in
  `music.py`, or `"under_lu"` on one voice cue of the sheet. A higher or lower
  floor under the voices: `FLOOR_DB_RMS`.
- Louder or quieter in one scene: the `TARGET` table in `music.py` holds the
  loudness of each stem in each scene.
- A different note or rhythm: the phrases (`THEME_A` and the others) and the
  drum patterns are plain lists near the top of `music.py`.
- What plays in a scene: one method for each scene, `scene_1_and_2` to
  `scene_11`.
- A designed sound: one function for each kind in `sfx.py`. A sound that the
  film's cue sheet already uses keeps its length (`HELD_LENGTH`).
- The pad where nobody speaks: `PAD_OPEN_CORNER` and `PAD_OPEN_OCTAVE_DB` in
  `music.py` set how much of it a phone speaker can play.

After a change, render, then run the report. It checks the length, the
silences, the loudness, the true peak, the music under each voice, the work
of the limiter, what is left on small speakers and that the stems still add
up to the full mix.

## How it is checked

The sound is built and checked by measurement: every claim about it in the
report is a number or a picture, not an opinion. `REPORT-sound.md` lists the
numbers and says plainly what a measurement cannot tell, which is whether it
sounds good. That needs a listener. `CREDITS-sound.md` lists the source and
the licence of every sound.
