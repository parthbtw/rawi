# ml/scripts

Python scripts that the Colab notebooks launch.

## rawi_bakeoff

Scores speech models, unchanged, on the Emirati test sets. Run it from this
folder, with the `rawi_eval` package installed.

```bash
# Run a few clips through one model and print reference against output
python -m rawi_bakeoff quick-look --results-dir <folder>

# Score every candidate on both test sets
python -m rawi_bakeoff run --results-dir <folder>

# Only some models or test sets, or only the first clips
python -m rawi_bakeoff run --results-dir <folder> \
    --models whisper-large-v3,cohere-transcribe-2 --datasets mixat_test --limit 50

# Rebuild scores and the results table from the saved transcripts
python -m rawi_bakeoff report --results-dir <folder> --benchmark-md ../../docs/benchmark.md

# Dry run with built-in sample clips and a fake model: no GPU, network or keys
python -m rawi_bakeoff run --results-dir <folder> --models fake --datasets sample

# Look closer at saved transcripts, without running a model: the effect of a
# standalone "and", demo clip candidates and the saved scores, in one file
python -m rawi_bakeoff analyse --results-dir <folder>
```

How it behaves:

- A transcript is saved the moment a clip is done. Stopping and starting
  again never repeats a saved clip.
- A model that fails to load, or has no key, is reported and skipped. The
  rest still run.
- A clip that fails is saved as failed, counts as an empty transcript in the
  scores, and is tried again on the next run.
- A model that fails 8 clips in a row is stopped and reported as failed,
  with the error. A model with no transcript at all is left out of the
  results table. API errors that
  cannot succeed on a second try (a bad request, a bad key, no permission,
  no such model) are not retried.
- Scores always come from the saved transcripts, so `report` can redo them
  with a newer glossary without running a model.

| Module | What it does |
| --- | --- |
| `config.py` | The test sets and candidate models, with their checked IDs. |
| `data.py` | Loads a test set as clips. Also holds the built-in sample. |
| `audio.py` | Converts every clip to 16 kHz mono, the same for every model. |
| `transcribers.py` | One wrapper per model family. |
| `runner.py` | The loop: transcribe what is missing, save, then score. |
| `scoring.py` | Scores saved transcripts with `rawi_eval`. |
| `report.py` | Builds the results table and the side by side view. |
| `store.py` | The layout of the results folder. |
| `cli.py` | The commands above. |

Secrets are read from environment variables: `HF_TOKEN`, `OPENAI_API_KEY`
and `GEMINI_API_KEY`. The notebook sets them from Colab's secrets panel.

## rawi_heritage

Checks and voices the synthetic heritage set in `ml/heritage`. The steps and
the rules of the set are in `ml/heritage/README.md`.

```bash
python -m rawi_heritage check
python -m rawi_heritage generate --out <folder>
python -m rawi_heritage generate --out <folder> --provider fake --limit 3
```
