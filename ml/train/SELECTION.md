# How the fine-tuned model is chosen

This file was written before the first training run. It is the only rule
that chooses between base models, runs and checkpoints.

## The rule

The winner is the checkpoint with the lowest average of its dev WER on the
Mixat dev slice and the Casablanca dev slice. If Casablanca is switched off
for a run, the Mixat dev slice alone decides. Bases and checkpoints are
chosen by this rule and nothing else.

The code that applies it is `rawi_train/selection.py`. A test checks that the
rule quoted in the code is the rule written here.

## What is scored

- The two dev slices are held out of training in every run. Their clip ids
  are committed in `data_lists/mixat_train.dev.txt` (300 clips of the Mixat
  train split) and `data_lists/casablanca_uae_validation.dev.txt` (163 clips
  of the Casablanca Emirati validation split).
- The slices were drawn once, with seed 20261211, from the clips that are
  usable and that the screen did not flag (see below). A test rebuilds both
  lists from the committed screen tables and the seed.
- WER and CER come from `rawi_eval.wer` and `rawi_eval.cer`, the same text
  normaliser the benchmark uses. Mixat is scored against its `transcript`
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
   every run either way.
2. Between runs. The best checkpoints of all runs are compared on the
   average dev WER of both slices, as soon as any of the runs trained on
   Casablanca. A run with Casablanca switched off never trained on the
   Casablanca dev slice either, so the slice is a fair measure for it too,
   and one number has to be compared across runs. Only when every run had
   Casablanca switched off does the Mixat dev slice alone decide between
   runs. Parth confirmed this reading on 11 December 2026, before the
   first run.
3. An exact tie in the score is settled by the lower average dev CER of the
   same slices, then by the earlier step, then by the run name.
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
