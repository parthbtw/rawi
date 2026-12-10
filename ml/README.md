# ml

Colab notebooks live in `ml/notebooks`. A notebook only sets secrets, mounts
Google Drive and launches scripts from `ml/scripts`, so the real logic stays
in plain Python files that can be linted and tested.

Rules for everything in this folder:

- Never train or tune on the Mixat test split or the Casablanca Emirati test
  split (config `UAE`, split `test`). They are scored only.
- Score with the `rawi_eval` package from `eval/`, so every model is
  measured the same way.
- Never write a secret into a notebook or script. Read secrets from Colab's
  secrets panel.
- Datasets, audio and model weights never go into git.
