# ml/train

The fine-tuning pipeline for the Rawi Emirati speech model. It fine-tunes two
base models, Cohere Transcribe 2.0 and Whisper large-v3, so the final model
can be chosen on evidence. The Colab notebook `ml/notebooks/train.ipynb`
launches this package as scripts. Steps for running it on Colab are in
`ml/notebooks/README.md`.

What is here so far is the early check: one weight update, a checkpoint, a
resume and a push for each base, with everything a long run needs already in
place (data loading, the training loop, checkpoints, the scratch repo). The
full runs, the dev slices, the selection rule and the winner push build on
it in the next pull request.

## Rules this package enforces

- **The test splits are out of reach.** The Mixat test split and the
  Casablanca Emirati test split are never used to train, tune or choose a
  model. `rawi_train/guard.py` only lets the sources in
  `rawi_train/config.py` be opened: the Mixat train split and the Casablanca
  Emirati validation split, each by the files of that one split.
  `tests/test_guard.py` fails if any code here names or loads a test split.
- **Two Hugging Face repos, two tokens.** Early checks and trial runs go to
  `parthbtw/rawi-emirati-asr-scratch` with the secret `HF_TOKEN_SCRATCH`.
  The repo that holds the winner, `parthbtw/rawi-emirati-asr`, cannot be
  written by anything in this package yet. A scratch token that could also
  write to the winner repo is refused.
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
  in the run. One is written when the timer runs out (20 minutes by default,
  never more than 30) and when a run stops. Only the newest is kept.
- Starting a run again in the same folder resumes it. The batches of an
  epoch depend only on the seed and the epoch number, so a resumed run ends
  with exactly the weights of an unbroken run. A run folder that belongs to
  a run with other settings or other clips is refused.
- Clips shorter than 0.5 seconds or longer than 30 seconds are left out. The
  Cohere processor refuses longer training audio and Whisper cuts at 30
  seconds.

## Layout

| Path | What it is |
| --- | --- |
| `rawi_train/config.py` | Base models, allowed data sources and repo names, all pinned. |
| `rawi_train/guard.py` | The lock that keeps the test splits out. |
| `rawi_train/data.py`, `audio.py`, `text.py` | Loading clips, 16 kHz mono audio, training text. |
| `rawi_train/adapters.py` | One adapter per model family: batches, loss, transcription. |
| `rawi_train/trainer.py`, `checkpoint.py` | The training loop, timed checkpoints and resume. |
| `rawi_train/hub.py` | Pushes to the scratch repo and the token checks. |
| `rawi_train/screen.py` | Finds clips whose audio holds more speech than their transcript. |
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

# Count the words an unchanged model hears beyond each transcript
python -m rawi_train screen --source mixat_train --output <file>.jsonl
```
