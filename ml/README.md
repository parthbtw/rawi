# ml

Colab notebooks live in `ml/notebooks`. A notebook only sets secrets, mounts
Google Drive and launches scripts from `ml/scripts`, so the real logic stays
in plain Python files that can be linted and tested.

Rules for everything in this folder:

- Never use the Mixat test split or the Casablanca Emirati test split
  (config `UAE`, split `test`) to train, tune or choose a model. For models,
  they are used for scoring only. Playing a few chosen test clips back in
  the app and in the people test is allowed.
- Score with the `rawi_eval` package from `eval/`, so every model is
  measured the same way.
- Never write a secret into a notebook or script. Read secrets from Colab's
  secrets panel.
- Datasets, audio and model weights never go into git.

## What is here

| Path | What it is |
| --- | --- |
| `notebooks/bakeoff.ipynb` | The bake-off notebook for Colab. Steps to run it are in `notebooks/README.md`. |
| `scripts/rawi_bakeoff` | The bake-off scripts the notebook launches. See `scripts/README.md`. |
| `heritage` | The synthetic heritage set: sentences rich in glossary terms and the voices that speak them. See `heritage/README.md`. |
| `notebooks/heritage.ipynb` | Voices the heritage set with text to speech and saves the audio to Google Drive. |
| `scripts/rawi_heritage` | The scripts that check and voice the heritage set. |
| `notebooks/score.ipynb` | Scores one model, the unchanged baseline or a fine-tuned checkpoint, on the heritage test set. |
| `tests` | Tests for the scripts, including a dry run of the whole notebook. |
| `requirements-colab.txt` | The libraries the bake-off notebook installs on Colab. |
| `notebooks/train.ipynb` | The fine-tuning notebook for Colab. Steps to run it are in `notebooks/README.md`. |
| `train` | The fine-tuning pipeline the notebook launches, with its own tests. See `train/README.md`. |

## Run the tests

```bash
cd ml
uv sync
uv run pytest
```

The tests need no GPU, no network and no keys. They use six built-in sample
clips and a fake model. `tests/test_notebook.py` runs the notebook from top
to bottom in that dry run mode.
