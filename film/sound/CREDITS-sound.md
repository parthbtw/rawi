# Sound credits: Rawi launch film

This file covers every sound in the film that is not a voice: the music and
the designed sounds. The voices are credited in the film's own credits file.

Short version for the screen: **Music and sound: original.**

## What is original, and what that means here

All music and all designed sounds were written for this film and computed by
the scripts in `film/sound/rawi_sound`. Every sound starts from one of two
things: a sine wave, or random numbers from a generator with a fixed seed
(noise). Filters, envelopes, echo and a computed room shape them.

- No samples, loops or sound libraries.
- No recordings of instruments, rooms, objects or people.
- No voices and no words.
- No impulse response of a real room. The room sound is shaped noise,
  computed in `rawi_sound/dsp.py`.
- No part of any other music. The three example films were measured for
  loudness and tone balance only. Nothing of their sound is used.
- Nothing paid, and nothing that needed an account or a key.

Because nothing comes from anyone else, no licence from anyone is needed.

The music is new music. It uses a frame drum pattern and a plucked string in
D minor that touches E flat for a light regional colour. It is not the
traditional music of any place and is not presented as such.

## The music

| Item | Source | Licence |
| --- | --- | --- |
| The film's score, 4:00, 120 beats a minute, D minor (`music-*-full.wav` and its five stems) | Original. Composed for this film and computed by `rawi_sound/music.py` with the instruments below. | Original work made for this film. No third party material. |

## The instruments of the music

| Instrument | How it is made | Licence |
| --- | --- | --- |
| Plucked string (the motif, the muted pulse) | Sine partials of a string that each die away at their own speed, a second string a touch off pitch beside it, shaped by a computed sound box curve. | Original |
| Hand drum, a frame drum (low stroke, edge stroke, ghost stroke) | Sine partials at the ratios of a round skin's vibration, plus a short burst of filtered noise for the hand. | Original |
| Strings and the dark pad | Several voices a little off pitch from each other, each reading one computed cycle of a wave with a chosen mix of harmonics. | Original |
| Bass | A sine wave with a few harmonics, gently rounded. | Original |
| The low tone that opens and ends the film | Three sine waves, on D and A. | Original |
| Thump and low hits | A sine wave that falls in pitch with two quiet harmonics. The low hits add the sine partials of three drum skins, each an octave above the last, and two short bursts of filtered noise for the stroke. | Original |
| Click, shaker, jingles, claps, air | The shaker, the claps and the air are filtered noise. The click is two very short sine rings with a little noise. The jingles are high sine partials with a little noise. | Original |
| Rises | Noise whose band sweeps upwards, with a group of string voices sliding up to D. | Original |
| Echo and room | A delay line, and a room made of decaying shaped noise. | Original |

## The mix

The music steps back under each voice, the tallest peaks are rounded and a
limiter holds the ceiling. All of this is gain curves and filters computed by
`rawi_sound/music.py`, `rawi_sound/render.py` and `rawi_sound/dsp.py`. No
plug-in and no outside processor is used, so nothing here needs a licence
either.

## The designed sounds

All in `sfx/`, with one line on each in `sfx-manifest.json`.

| Files | What | How it is made | Licence |
| --- | --- | --- | --- |
| `thread-pluck-01` to `-06`, `thread-pluck-low-01`, `-02` | The thread being touched, on D4, F4, G4, A4, C5, D5 and on D3, A3 | The plucked string above, dry. | Original |
| `weave-tick-01` to `-08` | A soft tick for letters and QR squares | Three very short sine rings and a little filtered noise. | Original |
| `stamp-01`, `-02` | The passport stamp | A low thud (a sine wave that falls in pitch) with short layers of filtered noise for the rubber and the paper, and two short sine rings for the knock of the handle. | Original |
| `paper-slide-01`, `-02` | The poster leaving the printer | Noise in a moving band with a slow roller wobble, and a soft landing. | Original |
| `low-hit-01` to `-03` | A low hit for the numbers | The low hit of the music, in three sizes. | Original |
| `whoosh-01` to `-05` | Air for a camera move | Noise in a band that sweeps, loudest near the end. | Original |
| `rise-2s`, `rise-4s` | A rise into a landing | The rise of the music, one bar and two bars long. | Original |
| `split-01` | The frame splitting | A crack of filtered noise with two sine rings, then a shimmer of short high sine rings. | Original |
| `tap-01`, `-02` | A finger on glass | A short low sine with a little filtered noise and two short high sine rings for the glass. | Original |
| `open-01`, `fold-01` | The mark opening and folding | Two soft notes built from sine waves, D and A, a fifth apart, swelling or falling. The opening has a faint breath of noise. | Original |

## Tools

These tools made and measured the sound. None of them puts any sound of its
own into the result. All are free, and none needed an account or a key.

| Tool | Version | Used for | Licence |
| --- | --- | --- | --- |
| Python | 3.12 | Runs the scripts | Python Software Foundation License |
| NumPy | 2.5.5 | The arithmetic | BSD 3-Clause |
| SciPy | 1.18.1 | Filters, resampling, spectra | BSD 3-Clause |
| soundfile, with libsndfile | 0.14.0, with 1.2.2 | Writes and reads the WAV files | BSD 3-Clause, and LGPL 2.1 or later for libsndfile |
| Matplotlib | 3.11.2 | Draws the pictures in the report | Matplotlib licence (based on the PSF licence) |
| ffmpeg | 6.1.1 | A second loudness meter, to cross check ours | GPL in this build. It only reads the files. |
| pytest | 9.2.0 | The tests | MIT |
| uv, ruff | 0.11.32, 0.17.6 | Installs the tools, checks the code style | MIT or Apache 2.0, MIT |

The loudness meter follows the public standard ITU-R BS.1770-4.

## Fonts and pictures

The sound work uses no fonts and no pictures of its own. The spectrogram
pictures in the report are drawn by the scripts from the rendered audio.
