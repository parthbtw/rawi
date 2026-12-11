"""Fine-tuning pipeline for the Rawi Emirati speech model.

The Colab notebook in ml/notebooks/train.ipynb only sets secrets, mounts
Google Drive and launches this package as scripts. Nothing here ever loads
the Mixat test split or the Casablanca Emirati test split: every dataset
load goes through `rawi_train.guard`.
"""
