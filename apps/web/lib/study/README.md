# The listener study

Six people, on Thursday 17 December 2026, read the captions of ten real
Emirati Arabic clips. Half of the clips carry the captions of a general
speech model, half carry Rawi's, both translated to English the same way,
in mixed order. After each clip they answer three questions. Nobody gives a
name.

This file is the plan, written before the study runs. The parts marked
"fixed" do not change once the first person has taken part. A change after
that is a new study with a new version number in `instrument.ts`.

## What is compared (fixed)

- Rawi: the frozen fine-tuned model, `parthbtw/rawi-emirati-asr` at revision
  `13b28de7bbe81c08aad6e7defa603227b963b16f`, the model of the live service.
- The general model: OpenAI gpt-transcribe, named in `settings.ts`. Parth
  chose it on 14 December 2026 over version 0 (Cohere Transcribe 2.0
  unchanged): it is the general speech AI people really use, and Rawi's
  pitch is about general speech AI. Its model id is `gpt-transcribe`, the
  model OpenAI's documentation recommends for recorded speech (checked on
  14 December 2026); the bake-off saved its transcripts under that id.

Both sets of captions are the saved transcripts of the benchmark runs on
Colab: the bake-off run of 10 and 11 December 2026 for the general model,
and the final test scoring of 13 December 2026 for Rawi. They are the same
transcripts that docs/benchmark.md scores. Nothing is transcribed again.

## The clips (fixed)

Ten clips of the Mixat test split, drawn by a rule that reads no model
output (`tools/draw_clips.py`, result in `draw.json`):

1. Test split of `sqrk/mixat-tri` at revision
   `ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed`, 1,585 clips. The row number is
   the clip's position in the split, counted from 0.
2. Kept: language labelled "Arabic" by Mixat (not mixed with English), 6 to
   15 seconds long, at least 15 words in the reference, not one of the 16
   Mixat clips chosen for playback before (those were picked by reading
   model outputs, so they cannot be part of a fair draw). 535 clips are
   kept.
3. Ranked by the SHA-256 hash of `rawi-study-2026-12-17:` followed by the
   row number, lowest first.
4. The first ten are taken. A clip is passed over, and the next one taken,
   only if its recording starts or ends in the middle of a word. This is
   measured first (`tools/edge_check.py`: the first or last 60 ms is within
   10 dB of the clip's speech level) and then confirmed by ear.

Result: rows 1191, 17, 163, 1370, 164, 137, 668, 994, 943 and 87. Rows 1006
and 1286 were passed over, because the check says they are cut at the end
and at the start. Reserves, in order: rows 870 and 1214. Rows 163 and 164
follow each other in the same recording.

All ten come from one podcast, so the study shows how people follow one
speaker's everyday Emirati Arabic. It does not show how they follow every
kind of Emirati speech.

Once chosen, these clips are playback clips under rule 6 of CLAUDE.md: they
never inform a training or tuning decision. `docs/benchmark.md` lists them
under "Playback clips", played in the listener study, and lists the two
reserves and the two clips passed over among the clips that are not played.

On 14 December 2026 Parth said yes to putting the ten clips in the clip
store, with the Mixat credit and licence shown. Each file is one whole row
of the test split, mixed down to mono 16 bit WAV at its own sample rate and
otherwise unchanged (`tools/fetch_audio.py`). The start page of the study
names Mixat, its creators and its licence (CC BY-NC-SA 4.0), with links to
the dataset and the licence text (`source.ts`). `CREDITS.txt` next to the
files in the clip store says the same. The two reserves are not in the
store.

The clips differ by about 7 dB in loudness, from -23 to -30 LUFS, and the
quietest are hard to hear on a phone. On 17 December 2026, before anyone
took part, Parth said yes to playing copies set to one even volume: -18
LUFS, with the rare loudest peaks held under -2 dB true peak
(`tools/level_clips.py`). The words and their timing are unchanged. The
copies, and a copy of the practice clip at the same volume, are in the
`study` folder of the clip store with their own `CREDITS.txt`, and the
study plays those. The first files stay where they were.

## The questions (fixed)

`instrument.ts` holds every question in English and Arabic. Question 1 was
written from the human reference transcripts only, before either model's
captions of these clips were read.

1. What does the speaker say? Four answers, one right. The right one
   says what the reference says; the three wrong ones are about something
   else. The answers are shown in a mixed order that differs per person.
2. How much of what was said did you understand? From "Nothing" to
   "All of it", five steps.
3. How much do you trust these captions? From "Not at all" to
   "Completely", five steps.

Before the ten clips comes one practice clip, the synthetic heritage clip of
the clip page with its saved captions. Its answers are never counted.

## Who sees what (fixed)

- People are numbered 1 to 6 by the person running the study.
- Odd numbers are group A, even numbers group B.
- Group A sees clips 1 to 5 of the draw with the general model's captions
  and clips 6 to 10 with Rawi's. Group B sees the reverse. So every clip is
  seen with both kinds of captions, by three people each.
- The order of the ten clips is shuffled for each person by a generator
  seeded with their number (`plan.ts`), with two limits: never more
  than two clips with the same kind of captions in a row, and rows 163 and
  164 never one right after the other.
- Nothing on the screen says which model wrote the captions. Both kinds look
  the same: the Arabic caption, the English under it, the same size, no
  heritage word marks.
- The captions appear when the person first presses Play and stay while
  they answer. The questions open once the clip has played to its end. The
  clip can be played again at any time.

## The English (one fixed batch, run once)

Both kinds of captions are translated by the app's own translation route,
POST /api/translate on the production address, which is what turns every
caption line of the app into English. One request per clip and kind, each
with that clip's whole transcript as one line, so neither kind's English can
borrow from the other's. The study needs 20 requests. The batch in
`batch.json` holds 36, so one yes covered any answer to the model question:
the ten clips and the two reserves, each with the general model, version 0
and Rawi. It is 4,415 Arabic characters, well under one US cent. Parth said
yes on 14 December 2026, and it ran once that day
(`tools/captions.mjs translate`), with 21 seconds between requests so it
stayed inside the route's limit for one visitor. Every answer came from
`gpt-6-luna`, the route's model. `captions.json` keeps the route, the model,
the time and the number of requests, and a test pins them. The version 0
lines are kept but not shown.

The English is frozen in `captions.json`. The only changes after that
are mechanical and the same for every kind: an em dash becomes a comma,
curly quotes become straight ones and spaces are made single. No line is
edited by hand.

The practice clip uses the English the clip page already shows for
heritage-2 (from `lib/translate/seed.json`), so it needs no request.

## How the result is counted (fixed)

- A session counts when all ten clips have all three answers. The practice
  clip never counts.
- If one number takes part twice, the first finished session counts, and
  the other is listed as not counted.
- Main number: right answers to question 1 with Rawi's captions and with the
  general model's captions, each out of the answers given (30 each with six
  people).
- Per person: right answers with each kind, and how many people had more
  right with Rawi, more with the general model, or the same.
- Questions 2 and 3: the average from 1 to 5 under each kind, and how often
  each answer was given.
- Every counted answer is shown. Nothing is left out. The result is the
  result of six people and ten clips, and is described as that.

The code that counts is `analysis.ts`; its tests pin these rules.

## The answers

- Answers are kept on the phone that runs the study (browser storage) and
  leave it only when someone taps Share or Save on the last screen.
- Nothing is sent to a server. No name, phone number or account is asked
  for. Two optional questions ask whether the person follows spoken Emirati
  Arabic, and which they read more easily, Arabic or English.
- The anonymous answers of all counted sessions are published with the
  result, so anyone can count again.
- `/study/collect` reads the files of several phones and shows the count.

## Running it on Thursday

1. On each phone, open the study address and type the person's number.
2. Headphones on. The practice clip first, then the ten clips: about 15
   minutes.
3. On the last screen, tap Share and send the file to Parth, or keep the
   phone if it is his own.
4. Parth opens `/study/collect`, adds every file and saves the joined file.
   That file goes into a pull request as `result.json`, and the results page
   shows the count.
