# ml/train

The fine-tuning pipeline for the Rawi Emirati speech model. It fine-tunes two
base models, Cohere Transcribe 2.0 and Whisper large-v3, so the final model
can be chosen on evidence. The Colab notebook `ml/notebooks/train.ipynb`
launches this package as scripts. Steps for running it on Colab are in
`ml/notebooks/README.md`.

The pipeline has five steps, each a script the notebook launches:

1. Early check: one weight update, a checkpoint, a resume and a push for each
   base, in about half an hour, so a long run does not fail late.
2. Prepare: build the train and dev clip stores from the two allowed splits,
   and from the synthetic heritage training clips when their folder is given.
3. Train: a full fine-tune of one base, with dev scoring, timed checkpoints
   on Google Drive and automatic resume. One run per base and per setting.
4. Select: apply the selection rule in `SELECTION.md` to every run.
5. Push the winner: the checkpoint the rule chose goes to the private winner
   repo, and its exact revision is printed.

No step produces a test number. The one final test scoring of the frozen
winner is done in `ml/notebooks/score.ipynb`.

## Rules this package enforces

- **The test splits are out of reach.** The Mixat test split and the
  Casablanca Emirati test split are never used to train, tune or choose a
  model. `rawi_train/guard.py` only lets the sources in
  `rawi_train/config.py` be opened: the Mixat train split and the Casablanca
  Emirati validation split, each by the files of that one split.
  `tests/test_guard.py` fails if any code here names or loads a test split.
- **The heritage test set is out of reach too.** The synthetic heritage
  training clips are an optional third source (`rawi_train/heritage.py`).
  They are read from the folder `ml/notebooks/heritage.ipynb` saved on
  Google Drive, and nothing in that folder is trusted: a clip is accepted
  only if its sentence, voice and text are the ones committed in
  `ml/heritage/train_manifest.jsonl`, its file has the SHA-256 the index
  recorded and the folder says it was voiced by Azure Speech. Every
  sentence id, sentence and voice of `ml/heritage/test_manifest.jsonl` is
  refused by the same lock, `rawi_train/guard.py`, and no heritage test
  audio is read anywhere in this package.
- **Dev scores choose, and nothing else.** Since 12 December 2026 the rule
  reads the joined WER (metric version 3, a standalone "and" joined to the
  next word), with the plain WER shown beside it. Since the same day a near
  tie between runs, 0.5 points or less on that score, goes to the run that
  wrote more distinctive heritage terms right on the heritage dev slice. The
  rule and its two gates are written in `SELECTION.md` and applied by
  `rawi_train/selection.py`. The dev clip ids are committed in `data_lists`
  and are held out of training in every run.
- **A checkpoint must stay quiet when nobody speaks.** Since 12 December
  2026 every dev pass also runs the pause check (`rawi_train/pause_check.py`):
  quiet speech after a 20 second wait, loud speech after a 20 second wait
  and 12 clips with no speech, all made from the Mixat dev slice and from
  computer made silence and noise. A checkpoint that fails the pause gate in
  `SELECTION.md` is not a candidate and its weights are not kept.
- **A checkpoint must not lose heritage terms.** Since 13 December 2026
  the best checkpoint of a run is a candidate only if it writes at least
  as many distinctive heritage terms correctly on the heritage dev slice
  as the unchanged model did at step 0 of the same run, 63 of 108 for
  Cohere Transcribe 2.0. That is the heritage gate in `SELECTION.md`. It
  is applied when the runs are compared. The training script is not
  changed by it and still keeps the best step that passes the pause gate.
  The heritage dev slice shares voices with the heritage training clips,
  so the gate stops a model getting worse and does not measure how much
  better it is.
- **Two Hugging Face repos, two tokens.** Early checks and trial runs go to
  `parthbtw/rawi-emirati-asr-scratch` with the secret `HF_TOKEN_SCRATCH`. A
  scratch token that could also write to the winner repo is refused. The repo
  that holds the winner, `parthbtw/rawi-emirati-asr`, is written by one
  function, called from one place, with the secret `HF_TOKEN_WINNER`, and it
  only takes the checkpoint the selection rule chose.
- **Private repos only.** A push is refused unless the Hub confirms that the
  target repo is private. Weights trained on this data must not be published.
- **No secrets, audio or weights in git.** Tokens are read from environment
  variables and never printed. Clips and checkpoints live on the Colab disk
  and Google Drive.

## How training works

- Full fine-tune: every weight is trainable. For Cohere Transcribe 2.0 the
  loss covers the transcript only, so its two word timing heads receive no
  gradient. Their inputs change during training, so word timings of a
  fine-tuned Cohere model must be checked before they are relied on.
- bf16: the maths runs in bf16 on the GPU (mixed precision) while the master
  weights stay in 32 bit, so small updates are not rounded away. Pushed
  checkpoints are stored in the precision the base is published in.
- A resume checkpoint holds the weights, the optimizer state and the position
  in the run. One is started every 25 minutes by default, never more than 30
  apart, and one is written when a run stops. A dev scoring pass does not
  stretch that: when the pass due next would end after the interval, the
  checkpoint is written before it, using the longest dev pass of the run so
  far as the estimate. The interval is not part of what identifies a run, so
  it can be changed between a run and its resume.
- Google Drive uploads in the background, so a file that is complete on the
  Colab disk can still be on its way when Colab disconnects. The checkpoint
  before the newest one is therefore kept for ten more minutes, and a
  checkpoint whose files are missing or short is skipped in favour of the
  one before it. The same holds for the best checkpoint of a run.
- Starting a run again in the same folder resumes it. The batches of an
  epoch depend only on the seed and the epoch number, so a resumed run ends
  with exactly the weights of an unbroken run. A run folder that belongs to
  a run with other settings or other clips is refused.
- Clips shorter than 0.5 seconds or longer than 30 seconds are left out. The
  Cohere processor refuses longer training audio and Whisper cuts at 30
  seconds.
- A full run scores both dev slices before the first step, twice per epoch
  and at the last step, runs the pause check each time, and keeps its best
  checkpoint by the selection rule among the steps that pass the pause gate.
  The transcripts of every scoring pass and pause check are saved next to
  the run. A run in which no step passes keeps no checkpoint and says so.
- The Casablanca switch (`--casablanca on` or `off`) sets whether the
  Casablanca train clips are trained on. Both dev slices are scored either
  way, so the effect of Casablanca can be read from two runs.
- The noise switch (`--noise on` or `off`) mixes crowd babble, coloured
  noise and a short echo into about half of the training clips. The same
  clip gets the same noise after a resume. Dev clips are never changed.
- The heritage switch (`--heritage on` or `off`, off by default) adds the
  synthetic heritage training clips to what is trained on: 432 clips, which
  are 144 sentences rich in Al Dhafra heritage terms, each voiced by three
  text to speech voices from other Gulf countries. The other 30 sentences,
  90 clips, are the heritage dev slice and are held out of training in
  every run. When the heritage stores were prepared, every run reports that
  slice at every dev pass, with the switch on or off: WER, plain WER, CER
  and how many distinctive heritage terms were written correctly. So a run
  with heritage on can be read against the same run with heritage off.
  Inside a run the report decides nothing. Between runs the count of terms
  is read twice: by the heritage gate, which a run passes with at least as
  many terms right as the unchanged model, and for a near tie. The pause
  gate never reads it.
  The heritage run is preferred when it is within 0.5 points on the
  selection score. The slice shares voices with its training clips, so that
  comparison favours it by design. The clips are synthetic, read in a
  fairly standard accent and not checked by a native speaker, so they can
  teach the spelling of a term and cannot teach Emirati pronunciation.
  `SELECTION.md` has the details.
- The pauses switch (`--pauses on` or `off`) teaches the model to write
  nothing when nobody speaks. Every training clip is speech from start to
  end, so with the switch on, in every epoch, about 45 in 100 clips get a
  stretch of silence or faint noise before the speech, after it or both, up
  to 29.5 seconds in all, and about half of those are also made quieter.
  About 6 in 100 clips are swapped for a clip with no speech at all, whose
  transcript is empty. The same clip gets the same treatment after a
  resume, and batches are built from the lengths the clips have with their
  pauses. A run with the switch off is the run it was before the switch
  existed, with the same fingerprint.
- A run folder is named after its settings: base, Casablanca switch, noise
  switch and epochs, then `--pauses-on` when the pauses switch is on, then
  `--heritage-on` when the heritage switch is on, then the learning rate
  when `--learning-rate` names one that is not the usual rate of the base
  (`...--epochs-4--pauses-on--heritage-on--lr-5e-06`). `push-scratch` takes
  the same `--pauses`, `--heritage` and `--learning-rate` to find that
  folder. A
  finished run is not trained again, and its resume checkpoint is removed
  to give Drive its space back.

## Data

| Source | Rows | Left out | Dev clips | Train clips |
| --- | --- | --- | --- | --- |
| Mixat train split (`sqrk/mixat-tri`) | 3,727 | 752 with extra speech, 123 unusable | 300 | 2,552 |
| Casablanca Emirati validation split | 813 | 2 with extra speech | 163 | 648 |
| Heritage training set, synthetic (`MyDrive/rawi/heritage/train`), only with `--heritage on` | 522 | none | 90 (30 sentences) | 432 |

Training audio: 5.7 hours of Mixat and 0.8 hours of Casablanca. Dev audio:
38 minutes of Mixat and 13 minutes of Casablanca.

`python -m rawi_train screen` found that 752 of the 3,604 usable Mixat train
clips (21 % of the clips, 2.6 of 9.0 hours) hold more speech than their
transcript. They are left out of training and out of the dev slice. `SELECTION.md` has the rule and the reason. The
screen tables in `data_lists` hold numbers only, never transcript text.

## Layout

| Path | What it is |
| --- | --- |
| `rawi_train/config.py` | Base models, allowed data sources and repo names, all pinned. |
| `rawi_train/guard.py` | The lock that keeps the test splits and the heritage test set out. |
| `rawi_train/data.py`, `audio.py`, `text.py` | Loading clips, 16 kHz mono audio, training text. |
| `rawi_train/adapters.py` | One adapter per model family: batches, loss, transcription. |
| `rawi_train/trainer.py`, `checkpoint.py` | The training loop, timed checkpoints and resume. |
| `rawi_train/hub.py` | Pushes to the scratch repo and to the winner repo, and the token checks. |
| `rawi_train/screen.py` | Finds clips whose audio holds more speech than their transcript. |
| `rawi_train/dev_split.py`, `data_lists` | The seeded dev slices: the code that draws them and the committed ids. |
| `rawi_train/prepare.py` | Builds the train and dev clip stores. |
| `rawi_train/evaluate.py` | Dev WER and CER with `rawi_eval`. |
| `rawi_train/selection.py`, `SELECTION.md` | The selection rule, in code and in words. |
| `rawi_train/augment.py` | The festival noise switch. |
| `rawi_train/heritage.py` | The heritage switch: the checked loader of the synthetic heritage training clips, the heritage dev slice and its report. |
| `rawi_train/pauses.py` | The pauses switch: waits, quieter speech and clips with no speech in training. |
| `rawi_train/pause_check.py` | The pause check at every dev pass and the pause gate. |
| `rawi_train/early_check.py`, `stages.py`, `cli.py` | The early check and the commands the notebook launches. |
| `rawi_train/tiny.py` | Tiny random models with the real architectures, for tests and dry runs. |
| `tests` | Tests, including the early check and the notebook as dry runs. |
| `requirements-colab.txt` | The libraries the notebook installs on Colab. |

## Run the tests

```bash
cd ml/train
uv sync
uv run pytest
```

The tests need no GPU and no keys. They train tiny random models that have
the real architectures and the real processors of both bases. Building those
downloads a few megabytes of processor and config files from the Hugging Face
Hub, never weights. Without a connection those tests are skipped, unless
`RAWI_REQUIRE_HUB=1` is set, as it is in CI.

## Commands

Run these from `ml/train`.

```bash
# The whole early check as a dry run: tiny models, made up clips, no Hub
python -m rawi_train early-check --work-dir <folder> --drive-dir <folder> \
    --dry-run --hub-dir <folder>

# The real early check, as the notebook runs it on Colab
python -m rawi_train early-check --work-dir /content/rawi_work \
    --drive-dir /content/drive/MyDrive/rawi/train

# Count the words an unchanged model hears beyond each transcript, then
# write the screen table and the dev ids of that source into data_lists
python -m rawi_train screen --source mixat_train --output <file>.jsonl
python -m rawi_train write-lists --source mixat_train --screen-output <file>.jsonl

# Build the train and dev stores (add --sample for made up clips). With
# --heritage-dir the heritage stores are built too.
python -m rawi_train prepare --stores <folder> \
    --heritage-dir /content/drive/MyDrive/rawi/heritage/train

# One full run. The run folder is <drive>/runs/<name made from the settings>
python -m rawi_train train --base cohere-transcribe-2 --stores <folder> \
    --drive-dir <drive> --casablanca on --noise off --epochs 4 \
    --pauses on --heritage on

# Apply the selection rule to every run under <drive>/runs
python -m rawi_train select --drive-dir <drive>

# Push the rule's winner to the winner repo (needs HF_TOKEN_WINNER)
python -m rawi_train push-winner --drive-dir <drive> --stores <folder> \
    --work-dir <folder>
```
