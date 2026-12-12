# How the fine-tuned model is chosen

This file was written before the first training run. It is the only rule
that chooses between base models, runs and checkpoints. It has changed once
since then. The change is dated and explained under "Changes to the rule".

## The rule

The winner is the checkpoint with the lowest average of its dev WER on the
Mixat dev slice and the Casablanca dev slice. If Casablanca is switched off
for a run, the Mixat dev slice alone decides. Bases and checkpoints are
chosen by this rule and nothing else.

WER here is the joined WER of metric version 3: a standalone "and" is
joined to the word that follows it, in references and model output alike,
before words are compared.

The code that applies it is `rawi_train/selection.py`. A test checks that the
rule and the metric quoted in the code are the ones written here.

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
- Each run keeps one checkpoint: its best so far by the rule.

The Mixat test split and the Casablanca Emirati test split are not loaded by
any code in `ml/train`. No test number is produced here. The one final test
scoring of the frozen winner happens in `ml/notebooks/score.ipynb`.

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
4. Heritage term accuracy, training loss, speed and the size of the model do
   not enter the choice. Experiments added later (festival noise, SADA,
   synthetic heritage speech) are separate runs judged by the same rule.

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
