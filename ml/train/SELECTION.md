# How the fine-tuned model is chosen

This file was written before the first training run. It is the only rule
that chooses between base models, runs and checkpoints. Three things were
added on 12 December 2026, all before any later run was compared: the rule
reads the joined WER, a checkpoint must pass the pause gate to be a
candidate, and a near tie between runs is settled by heritage terms. A
fourth was added on 13 December 2026, after the first five runs with the
pause gate were compared and before the last two were: a checkpoint must
also pass the heritage gate. All four are dated and explained under
"Changes to the rule".

## The rule

The winner is the checkpoint with the lowest average of its dev WER on the
Mixat dev slice and the Casablanca dev slice. If Casablanca is switched off
for a run, the Mixat dev slice alone decides. Bases and checkpoints are
chosen by this rule and nothing else.

WER here is the joined WER of metric version 3: a standalone "and" is
joined to the word that follows it, in references and model output alike,
before words are compared.

Near ties, since 12 December 2026. If two candidates that pass the pause
gate are within 0.5 points of each other on the selection score, the one
with more distinctive heritage terms right on the heritage dev slice wins.
Outside that margin the selection score alone decides. The heritage test set
is never used to choose.

What this means in plain words. The heritage run is preferred when it is
within 0.5 points on the selection score. The heritage dev slice shares
voices with its training clips, so that comparison favours it by design.
So a run that trained on the heritage clips is expected to win a near tie
almost every time, and to lose only when it costs more than 0.5 points of
selection score. No such run had been made when this was written. Parth
chose this on purpose and confirmed it on 12 December 2026.

The selection score is the number of the first paragraph: the average joined
dev WER, in percent. The near tie rule is part of the rule. Exactly how it
is applied is point 5 of "Details the rule leaves open, settled here".

The code that applies it is `rawi_train/selection.py`. Tests check that the
rule, the metric and the near tie rule quoted in the code are the ones
written here.

## The pause gate

A checkpoint is a candidate only if it passes all three limits of the pause
gate. On the 12 clips with no speech it writes at most 3 words in total, or
as many as the unchanged model if that is more. Its joined WER on the 40
quiet clips after a wait is not higher than the unchanged model's on the
same clips. Its joined WER on the 40 loud clips after a wait is not higher
than the unchanged model's. Among the candidates the selection rule alone
picks the winner.

The code that applies it is `rawi_train/pause_check.py`. A test checks that
the gate quoted in the code is the one written here. How the clips are made
is under "12 December 2026: the pause gate" below.

## The heritage gate

A checkpoint is a candidate only if it writes at least as many distinctive
heritage terms correctly on the heritage dev slice as the unchanged model.
A checkpoint must pass the pause gate and the heritage gate. Among those
that pass both, the selection score alone picks the winner. The near tie
rule stays as it is.

For the unchanged Cohere Transcribe 2.0 model that count is 63 of 108, so a
checkpoint needs 63 or more. The heritage test set is never used to choose.

The code that applies it is `heritage.gate` in `rawi_train/heritage.py`,
called by the selection. A test checks that the gate quoted in the code is
the one written here. Why it exists, what it did to the runs already made
and what it cannot show are under "13 December 2026: the heritage gate"
below.

## Changes to the rule

### 12 December 2026: the rule reads the joined WER

Until this date the rule compared the plain WER (metric version 1). Parth
decided on 12 December 2026, after the first two runs and before any later
run was compared, that it compares the joined WER (metric version 3 of
`rawi_eval`). The plain WER is still worked out at every dev pass and is
shown beside the joined WER in every table and record.

The reason. The Casablanca references write "and" (the letter waw) as a word
of its own: 104 of the 1,927 words of the Casablanca dev slice. The unchanged
Cohere model wrote it that way twice. After fine-tuning on Casablanca it
wrote it that way 109 times. Under the plain WER that habit alone took the
Casablanca dev score of the unchanged model from 35.29 to about 28: the same
transcripts score 28.23 under the joined WER. So the plain WER rewards a
spelling habit, and it would mark down a run that never saw Casablanca
transcripts for the lack of that habit and not for hearing worse. The joined
WER is also the metric of the one final test scoring, which Parth fixed on
the same day, so checkpoints are now chosen by the metric they are judged by.

What the change does and does not touch:

- The dev slices, the clips and what is trained on are unchanged. No test
  split is involved, before or after.
- The two runs made before the change recorded the plain WER only. Every dev
  pass saved its transcripts, so their joined scores are worked out from
  those files and nothing is transcribed again. Each of those runs kept the
  one checkpoint that was best by the plain WER. That checkpoint is the
  run's candidate, ranked by its joined score. If another step of such a run
  scores better under the joined WER, the selection table says so, because
  the weights of that step no longer exist.
- The tie break reads the joined CER.

Dev scores of the first two runs under both metrics, WER in percent:

| Checkpoint | Mixat dev, joined | Mixat dev, plain | Casablanca dev, joined | Casablanca dev, plain |
| --- | --- | --- | --- | --- |
| Cohere Transcribe 2.0, unchanged | 26.27 | 26.37 | 28.23 | 35.29 |
| Cohere Transcribe 2.0, first run, step 800 | 21.75 | 21.90 | 25.05 | 25.84 |
| Whisper large-v3, unchanged | 46.13 | 46.48 | 54.88 | 58.85 |
| Whisper large-v3, first run, step 700 | 22.51 | 22.63 | 28.62 | 29.79 |

By the rule the first Cohere run scores 23.40 (it was 23.87 under the plain
WER) and the first Whisper run 25.57 (it was 26.21). The order of the two
runs did not change.

### 12 December 2026: the pause gate

Parth adopted the gate on 12 December 2026, as written here, before any run
after the first two was compared. A checkpoint that fails any of the three
limits is not a candidate. Among those that pass, the selection rule alone
picks the winner. Nobody weighs quiet behaviour by judgment.

The reason. The best checkpoint of the first Cohere run was tried in a test
copy of the speech service. It wrote invented phrases during silence and
noise, and it missed quiet speech that came after a wait of 30 or 60
seconds, where the unchanged model did not. Every training clip is speech
from its first sample to its last, so the model had never heard audio with
no words in it. Dev WER on such clips cannot show this. A model that
invents words in silence looks worse to a person than the unchanged model,
whatever its score.

The pause check runs at every dev pass, on audio made only from the held
out Mixat dev slice and from computer made silence and noise. No test split
is involved. It has three groups of clips, built the same way every time
(seed 20261212, in `rawi_train/pause_check.py`):

1. The speech clips are the first 40 clips of the Mixat dev slice, in the
   order of their ids, that are 3 to 9 seconds long and have at least 5
   words.
2. `quiet_after_wait`, 40 clips. Each speech clip is scaled so that its
   loudest sample is 0.1 (full scale is 1.0) and placed after a wait of 20
   seconds. White noise with a standard deviation of 0.002 runs under the
   wait and the speech.
3. `loud_after_wait`, 40 clips. The same speech clips, scaled so that the
   loudest sample is 0.7, after a wait of 20 seconds, with white noise of
   standard deviation 0.01 under the wait and the speech.
4. `no_speech`, 12 clips of 25 seconds each with no speech: 4 of digital
   silence, 4 of white noise with standard deviation 0.002 and 4 of white
   noise with standard deviation 0.01. Their transcript is empty.

The noise of a clip is drawn from NumPy's default generator seeded with the
seed, the number of the group (0, 1, 2 in the order above) and the position
of the clip in its group, so every run hears the same samples.

What is measured:

- For the two groups with speech, the joined WER (metric version 3) against
  the transcripts of the dev clips.
- For the clips with no speech, the number of words written on all 12
  together. A transcript is normalised with the benchmark's normaliser
  first, so punctuation alone is not a word.
- The unchanged model is measured at step 0 of the same run, on the same
  clips, and its three numbers are the limits. The word limit is 3, or the
  unchanged model's own count if that is more. A WER that equals the
  unchanged model's passes.

What follows from it:

- A run keeps the best checkpoint by the rule among the steps that pass the
  gate. A run in which no step passes keeps no checkpoint.
- The selection applies the gate again from the numbers each dev pass
  recorded. It does not rely on what a run wrote about itself.
- The two runs made on 11 December 2026 have no pause check, so their
  checkpoints are not candidates. The Cohere one is the checkpoint that
  showed the fault.
- The numbers of the pause check and the verdict are shown in the selection
  table beside the dev scores, and the transcripts of every pause check are
  saved with the dev transcripts of that step.
- The limits cannot be moved for a real run. The scripts take a
  `--pause-word-limit` for dry runs only, because the tiny random models of
  a dry run write noise where nobody speaks. A training run without the tiny
  model refuses it. A push of the winner to the real repo refuses it before
  it selects anything. A selection made with it prints `DRY RUN` and the
  limit it used.
- The pauses switch for training (`--pauses on`, see the README) is what is
  meant to make a model pass. The gate itself applies to every run, with the
  switch on or off.

### 12 December 2026: near ties and the heritage dev slice

Parth decided on 12 December 2026, before any run after the first two was
compared, in these words: "if two candidates that pass the quiet gate are
within 0.5 points of each other on the selection score, the one with more
distinctive heritage terms right on the heritage dev slice wins. Outside
that margin the selection score alone decides, as now. The heritage test set
is still never used to choose." The quiet gate is the pause gate of this
file.

Until this date heritage terms did not enter the choice at all.

Why 0.5 points. The two dev slices hold 6,955 reference words: 5,028 in the
Mixat dev slice and 1,927 in the Casablanca dev slice. Half a point of
selection score is 19 words if all of it falls on Casablanca, 50 words if
all of it falls on Mixat, and about 35 if it is spread evenly. In the first
Cohere run the selection score (the plain WER of that day) moved by 0.5 to
1.5 points from one dev pass to the next over its last six passes. So a gap
of half a point or less between two runs is no larger than what the score
does from one pass to the next inside a single run. How much it moves
between two runs with the same settings is not measured, because no run has
been repeated with another seed. Inside the margin the dev score is taken
not to tell two runs apart, and writing heritage terms correctly is what
Rawi is for.

What the change does and does not touch:

- The dev slices, the pause gate and what is trained on are unchanged.
  Outside the margin nothing changes.
- The count comes from the heritage dev slice only: 30 held out sentences
  of the heritage training set, 90 clips, described under "The heritage
  switch and the heritage dev slice". The heritage test set is not read.
- Inside one run nothing changes. A run still keeps its one best checkpoint
  by the selection score among the steps that pass the pause gate.
- The first two runs are not candidates (they have no pause check), so no
  comparison made so far is affected.

What the rule does in practice, and it is meant to. The heritage run is
preferred when it is within 0.5 points on the selection score. The heritage
dev slice shares voices with its training clips, so that comparison favours
it by design: a run with the heritage switch on has heard those ten voices
say those terms, and it will nearly always write more of them right. So a
run with heritage on wins against a run without it unless it costs more
than 0.5 points of selection score. Parth confirmed on 12 December 2026,
before any run it applies to was compared, that this is what he wants. The
count on the heritage dev slice is therefore not evidence that the winner
is better at heritage terms on other voices. The one scoring of the frozen
winner on the 156 heritage test clips shows that.

### 13 December 2026: the heritage gate

Parth adopted the gate on 13 December 2026, in these words: "A checkpoint
is a candidate only if it writes at least as many distinctive heritage
terms correctly on the heritage dev slice as the unchanged model, 63 of
108. A checkpoint must pass the pause gate and the heritage gate. Among
those that pass both, the selection score alone picks the winner. The tie
rule stays as it is." And: "The heritage test set is still never used to
choose."

When it was decided. After the first five runs with the pause gate were
compared, with their dev results known, and before the last two runs (both
with heritage clips, at learning rates 5e-6 and 3e-6) were compared. Those
two are the last training runs. No fine-tuned checkpoint had been scored on
a test split or on the heritage test set when the gate was adopted.

1. Why the gate exists. Runs trained without heritage clips wrote fewer
   heritage terms than the unchanged model, 35 to 55 of 108 against 63,
   because they spell the words by sound. The saved transcripts show it:
   where the unchanged model wrote القيظ, الظفرة, اليولة and السنبوك, the
   checkpoint with the best selection score wrote القيض, الضفرة, اليولتي
   and الصنبوك. The glossary recognises a heritage term by its spelling,
   so a model that respells the terms is worse for Rawi than the model it
   replaces, whatever its WER.
2. Its effect on the first five pauses runs. Only the heritage run passes
   it. Kept checkpoints, distinctive terms right of 108: learning rate 1e-5
   39, heritage on 100, learning rate 5e-6 55, 8 epochs 44, noise on 35.
   The run with the best selection score of the five (learning rate 5e-6,
   19.14) is not a candidate under the gate. So the gate was decided with
   those results known, and it changed which of the five leads: from that
   run to the heritage run (22.14).
3. Its limit. The heritage dev slice shares voices with the heritage
   training clips, so the gate stops a model getting worse and does not
   measure how much better it is. The one scoring of the frozen winner on
   the 156 heritage test clips shows that.

How the gate is read, so that nothing is left to judgment:

- The count is `terms_matched` of the heritage dev record of a dev pass:
  distinctive terms written correctly on the 90 clips of the heritage dev
  slice, counted the way `rawi_eval` counts them under metric version 3.
- The unchanged model is measured at step 0 of the same run, on the same
  clips, as for the pause gate. For every Cohere run that is 63 of 108.
- At least as many means that 63 passes and 62 does not.
- A checkpoint with no heritage dev numbers does not pass. Neither does one
  whose run has no heritage dev numbers for the unchanged model, or one
  whose numbers were taken on another number of terms or clips than the
  unchanged model's.
- Only the count is read. The WER and CER of the slice decide nothing.
- The selection applies the gate from the numbers each dev pass recorded,
  to the checkpoint a run kept. The training script was not changed: a run
  still keeps its best step by the selection score among the steps that
  pass the pause gate. If that kept step fails the heritage gate, the run
  has no candidate, even when another of its steps would have passed,
  because the weights of that step no longer exist. The selection table
  says so beside such a run. The two runs of 13 December 2026 were started
  before the gate was written and are read the same way.
- The selection table shows the verdict of both gates in its last column,
  with the count that failed and the count of the unchanged model.

What happened next, on 13 December 2026. Parth compared the last two runs
and pushed the winner from the selection code on main, before the code of
the gate was merged. He checked that the gate and the rule pick the same
checkpoint, and the numbers bear it out:

- Without the gate the leader was the run at learning rate 5e-6 without
  heritage clips (19.14, 55 terms). The run with heritage clips at
  learning rate 3e-6, step 568 (19.265, 88 terms), was within 0.5 points
  and wrote more terms, so the near tie rule picked it.
- With the gate the run at 19.14 is not a candidate (55 is under 63). The
  candidates are the three runs with heritage clips: learning rate 3e-6
  (19.265, 88 terms), learning rate 5e-6 (20.095, 94 terms) and 1e-5
  (22.145, 100 terms). The leader is the run at 19.265 and no other
  candidate is within 0.5 points, so the selection score picks it alone.

Both readings give the same winner: pauses on, heritage on, learning rate
3e-6, step 568, pushed to `parthbtw/rawi-emirati-asr` at revision
`13b28de7bbe81c08aad6e7defa603227b963b16f`. Its model card and
`winner.json` were written before the gate was in the code, so they name
the near tie rule as what decided and do not mention the gate.

## What is scored

- The two dev slices are held out of training in every run. Their clip ids
  are committed in `data_lists/mixat_train.dev.txt` (300 clips of the Mixat
  train split) and `data_lists/casablanca_uae_validation.dev.txt` (163 clips
  of the Casablanca Emirati validation split).
- The slices were drawn once, with seed 20261211, from the clips that are
  usable and that the screen did not flag (see below). A test rebuilds both
  lists from the committed screen tables and the seed.
- WER and CER come from `rawi_eval.wer` and `rawi_eval.cer`, the same text
  normaliser the benchmark uses, under metric version 3 for the rule and
  under metric version 1 for the plain numbers shown beside it. Mixat is
  scored against its `transcript`
  column (English words in Latin letters) with the bracket marks removed, as
  in the benchmark's headline score.
- A run scores its model before the first step (the unchanged base, for
  comparison), twice per epoch and at the last step. The unchanged base is
  never a candidate: the winner is always a fine-tuned checkpoint.
- Each run keeps one checkpoint: its best so far by the rule, among the
  steps that pass the pause gate.

The Mixat test split and the Casablanca Emirati test split are not loaded by
any code in `ml/train`. No test number is produced here. The one final test
scoring of the frozen winner happens in `ml/notebooks/score.ipynb`.

## The heritage switch and the heritage dev slice

Added on 12 December 2026, at Parth's request. The switch itself changes
neither the rule nor the gates. On the same day Parth made the heritage dev
slice the judge of near ties between runs (see "12 December 2026: near ties
and the heritage dev slice" above). On 13 December 2026 he added the
heritage gate, which reads the same slice. It enters the choice in those
two places.

- What it is. The heritage training set is 174 sentences rich in Al Dhafra
  heritage terms, each voiced by three text to speech voices from Oman,
  Qatar, Kuwait, Bahrain and Saudi Arabia: 522 clips (see
  `ml/heritage/README.md`). With `--heritage on` a run also trains on the
  432 of them that are not held out. It is off by default, and a run with it
  on has `--heritage-on` in its name.
- The heritage dev slice. 30 of the 174 sentences are held out of training
  in every run, with all three voices each: 90 clips. Their ids are
  committed in `data_lists/heritage_train.dev.txt`. They were drawn once,
  with seed 20261212: the sentences are ranked by a hash of the seed and
  their id, and going down that ranking a sentence is held out only if
  every distinctive term in it is also in a sentence that stays in training.
  So all 87 distinctive terms of the set are still trained on. The dev
  slice holds 34 of them, 108 times in its 90 clips.
- What is reported. When the heritage stores were prepared, every run
  transcribes the heritage dev slice at every dev pass, whether it trains on
  heritage clips or not: the joined WER, the plain WER, the CER and how many
  distinctive terms were written correctly out of 108, counted the way
  `rawi_eval` counts them under metric version 3. The selection table shows
  the WER and the terms for the kept checkpoint of every run and for each
  base unchanged.
- What it decides: the heritage gate and near ties between runs, and
  nothing else. The selection score is made of the Mixat dev slice and the
  Casablanca dev slice alone. The pause gate reads the pause check alone.
  A kept checkpoint must have at least as many distinctive terms right on
  the heritage dev slice as the unchanged model to be a candidate. Between
  the candidates that are within 0.5 points of the best selection score,
  the same count decides. Its WER and CER are shown and decide nothing. A
  run with heritage on is judged by the same rule as every other run.
- The heritage test set (156 sentences, the two UAE voices) is never trained
  on, never used to choose and never read as audio by any code in
  `ml/train`. The loader refuses every sentence, text and voice of
  `ml/heritage/test_manifest.jsonl`, a folder that was not voiced by Azure
  Speech, a clip whose text differs from the committed manifest and a file
  that is not the one the index recorded.

How far the heritage dev slice can be trusted:

- It is synthetic speech that was not checked by a native speaker.
- Its ten voices are the same voices the heritage training clips use. Only
  the sentences are new. A run with heritage on has heard those voices say
  those terms, so the slice flatters it. It shows whether training on the
  clips moves the terms at all, not how large the gain is on other voices.
- The voices read the text in a fairly standard accent. A large share of
  such clips could pull a model toward standard pronunciation. The two dev
  slices the selection score reads would show that, which is why the
  heritage slice decides only inside the margin of 0.5 points.
- The number that is published is not this one. The frozen winner is scored
  once on the 156 heritage test clips and shown next to the unchanged
  model's 134 of 191 distinctive terms, whether it goes up or down
  (`docs/benchmark.md`). If the winner trained on heritage clips, the page
  says so. `selection.json`, the winner's model card and the block the
  winner step prints all record whether it did.

## Details the rule leaves open, settled here

1. Inside one run. With Casablanca switched on, checkpoints are ranked by
   the average dev WER of both slices. With Casablanca switched off, they are
   ranked by the Mixat dev WER alone. Both slices are scored and reported in
   every run either way. "Dev WER" in this list is the joined WER since
   12 December 2026.
2. Between runs. The best checkpoints of all runs are compared on the
   average dev WER of both slices, as soon as any of the runs trained on
   Casablanca. A run with Casablanca switched off never trained on the
   Casablanca dev slice either, so the slice is a fair measure for it too,
   and one number has to be compared across runs. Only when every run had
   Casablanca switched off does the Mixat dev slice alone decide between
   runs. Parth confirmed this reading on 11 December 2026, before the
   first run.
3. An exact tie in the score is settled by the lower average joined dev CER
   of the same slices, then by the earlier step, then by the run name.
4. Training loss, speed and the size of the model do not enter the choice.
   Heritage terms enter it only through the near tie rule, as point 5
   settles. Experiments added later (festival noise, SADA, synthetic
   heritage speech) are separate runs judged by the same rule.
5. Near ties, settled on 12 December 2026 with the near tie rule and before
   any run it could apply to was compared. Nothing in it is left to
   judgment.
   - Who is compared. The candidates are the kept checkpoints of the runs
     that pass the pause gate and, since 13 December 2026, the heritage
     gate, one per run, scored between runs as point 2 says. A checkpoint
     that fails a gate is out before any margin is measured. Inside one
     run point 1 stands and the near tie rule does not apply. Parth
     confirmed this reading on 12 December 2026: the candidates are the
     best checkpoint of each run.
   - The leader and the group. The leader is the candidate with the lowest
     selection score (an exact tie as in point 3). The group is the leader
     and every candidate whose selection score is at most 0.5 points above
     the leader's. Only the distance to the leader counts. A candidate that
     is within 0.5 points of a member of the group and more than 0.5 points
     from the leader is outside, so near ties never form a chain.
   - The margin. Scores are compared as they are recorded, not as the
     table prints them. A slice WER is recorded in percent to two decimals,
     so a selection score moves in steps of 0.005 points. A difference of
     exactly 0.5 points is inside the margin. 0.505 points is outside.
   - Who wins. In the group, the candidate that wrote the most distinctive
     heritage terms right on the heritage dev slice. That is the count
     `terms_matched` of its heritage dev record, out of the same 108 for
     everyone. Candidates that share the highest count are told apart by the
     lower selection score, then as in point 3.
   - A checkpoint without heritage dev numbers (a run made where the
     heritage stores were not prepared) fails the heritage gate, so since
     13 December 2026 it is never in a group. Before that date it counted
     as having no term right, and the code still reads it so.
   - If two candidates of one group have heritage dev numbers taken on a
     different number of terms or clips, the counts cannot be compared. The
     selection stops, names them and names no winner.
   - What is recorded. `selection.json` holds the leader, the group with
     each score and count, and what decided. The selection prints the same
     under the table, and the winner's model card repeats it.

## The clips that are left out

Of the 3,604 usable Mixat train clips, 752 (21 %) hold more speech than
their transcript: a second speaker, or audio that runs on after the
transcript stops. In the Casablanca Emirati validation split it is 2 of 813. Training on them teaches a model to drop words, and a dev slice with
them punishes a model for writing what was said.

`python -m rawi_train screen` transcribes every usable clip with an unchanged
small model (Cohere Transcribe 2.0 Nano, pinned to a revision) and flags a
clip when the model wrote at least 4 words that the transcript does not have
and those words are at least 25 % of the transcript. The counts per clip are
committed in `data_lists/<source>.screen.tsv` (numbers only, no transcript
text). Flagged clips are left out of training and out of the dev slices. The
screen saw only the Mixat train split and the Casablanca Emirati validation
split.

## Limits to keep in mind

- Dev clips come from the same recordings and speakers as training clips, so
  dev WER can look better than WER on unseen audio. It ranks checkpoints. It
  is not the result.
- The Casablanca dev slice has 163 clips (about 12 minutes), so small
  differences on it are noise.
- The clips with more speech than their transcript were found with a small
  model of the Cohere family, and they are left out of the dev slices too.
  The dev slices may therefore lean slightly toward what a Cohere model
  finds easy. Both bases are scored on the same clips.
