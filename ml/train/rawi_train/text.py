"""Turns a reference transcript into the text a model is trained to write."""

from __future__ import annotations

import unicodedata

from rawi_train.config import SourceSpec


def training_text(source: SourceSpec, raw: str) -> str:
    """Return the training target for one transcript.

    Mixat marks English words with square brackets, sometimes inside an
    Arabic word. The scoring normaliser reads a bracket as a word break, so
    the target uses a space there and the model learns the same word breaks
    it is scored on. Nothing else is changed: spelling, letters and any
    punctuation stay as the annotators wrote them.
    """
    text = unicodedata.normalize("NFC", raw)
    if source.strip_brackets:
        text = text.replace("[", " ").replace("]", " ")
    return " ".join(text.split())
