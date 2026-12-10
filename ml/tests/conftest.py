"""Shared test helpers for the bake-off scripts."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import pytest

from rawi_bakeoff.config import ModelSpec
from rawi_bakeoff.store import ResultStore
from rawi_bakeoff.transcribers import FakeTranscriber
from rawi_eval import GlossaryTerm


class CountingTranscriber(FakeTranscriber):
    """The fake model, but it remembers how many clips it was asked for."""

    def __init__(self, spec: ModelSpec, *, fail_lengths: Sequence[int] = ()) -> None:
        super().__init__(spec)
        self.clips_seen = 0
        self.closed = False
        self.fail_lengths = set(fail_lengths)

    def _transcribe_batch(self, audio: Sequence[np.ndarray]) -> list[str]:
        self.clips_seen += len(audio)
        if any(len(samples) in self.fail_lengths for samples in audio):
            raise RuntimeError("the model choked on this clip")
        return super()._transcribe_batch(audio)

    def close(self) -> None:
        self.closed = True


@pytest.fixture
def store(tmp_path) -> ResultStore:
    return ResultStore(tmp_path / "results")


@pytest.fixture
def terms() -> list[GlossaryTerm]:
    """A tiny glossary whose terms occur in the built-in sample."""
    return [
        GlossaryTerm(id="naqa", term="ناقة"),
        GlossaryTerm(id="sadu", term="سدو"),
        GlossaryTerm(id="mazayna", term="مزاينة", variants=("مزاينه",)),
        GlossaryTerm(id="saqqar", term="صقار"),
    ]
