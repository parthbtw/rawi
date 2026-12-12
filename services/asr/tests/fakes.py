"""Stand-ins for a real model and for the Hugging Face hub.

The tests have no model packages, no GPU and no network. These fakes let
them run the real engine code, the real app and the real smoke check around
a pretend model that "hears" one scripted sentence in every burst of sound.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path

import numpy as np

from rawi_asr.config import Settings
from rawi_asr.hf_engine import HfEngine, TimestampsUnavailable, load_hf_engine
from rawi_asr.lines import Word
from rawi_asr.vad import speech_regions

MODEL_ID = "rawi-tests/fake-model"
OLD_REVISION = "1" * 40
NEW_REVISION = "2" * 40
MODEL_TYPE = "fake"

# Not sentences of the stub, so a test can tell the two apart.
SENTENCES = (
    "هذه جملة أولى للاختبار فقط",
    "وهذه جملة ثانية أطول قليلا من الجملة الأولى",
)


class FakeBackend:
    """Hears `sentences`, in order, one for each burst of sound."""

    def __init__(
        self, sentences: Sequence[str] = SENTENCES, *, timestamps: bool = True
    ) -> None:
        self.sentences = tuple(sentences)
        self.timestamps = timestamps
        self.word_calls = 0
        self.text_calls: list[int] = []
        self._next_sentence = 0

    def words(self, samples: np.ndarray) -> list[Word]:
        self.word_calls += 1
        if not self.timestamps:
            raise TimestampsUnavailable("this fake has none")
        words: list[Word] = []
        for position, (begin, end) in enumerate(speech_regions(samples)):
            parts = self.sentences[position % len(self.sentences)].split()
            step = (end - begin) / len(parts)
            words.extend(
                Word(begin + index * step, begin + (index + 0.9) * step, part)
                for index, part in enumerate(parts)
            )
        return words

    def texts(self, pieces: Sequence[np.ndarray]) -> list[str]:
        self.text_calls.append(len(pieces))
        heard = []
        for _ in pieces:
            heard.append(self.sentences[self._next_sentence % len(self.sentences)])
            self._next_sentence += 1
        return heard


class FakeHub:
    """A model repo with two revisions, laid out like the Hugging Face cache."""

    def __init__(self, root: Path, model_type: str = MODEL_TYPE) -> None:
        self.root = root
        self.requests: list[tuple[str, str]] = []
        # The file filter each request carried, None for the whole repo.
        self.patterns: list[list[str] | None] = []
        for revision in (OLD_REVISION, NEW_REVISION):
            folder = root / "snapshots" / revision
            folder.mkdir(parents=True)
            (folder / "config.json").write_text(json.dumps({"model_type": model_type}))

    def add_folder(self, revision: str, path: str, model_type: str = MODEL_TYPE):
        """Put a second model into a folder of one revision."""
        folder = self.root / "snapshots" / revision / path
        folder.mkdir(parents=True)
        (folder / "config.json").write_text(json.dumps({"model_type": model_type}))

    def snapshot_download(
        self, repo_id: str, *, revision: str, allow_patterns: list[str] | None = None
    ) -> str:
        self.requests.append((repo_id, revision))
        self.patterns.append(allow_patterns)
        folder = self.root / "snapshots" / revision
        if repo_id != MODEL_ID or not folder.is_dir():
            raise FileNotFoundError(f"{repo_id} has no revision {revision}")
        return str(folder)


def fake_settings(revision: str = NEW_REVISION, **changes: object) -> Settings:
    values = {"model_id": MODEL_ID, "model_revision": revision} | changes
    return Settings(**values)


def fake_engine(
    hub: FakeHub,
    revision: str = NEW_REVISION,
    backend: FakeBackend | None = None,
    **changes: object,
) -> HfEngine:
    """Load the fake model through the same code path as a real one."""
    backend = backend or FakeBackend()
    return load_hf_engine(
        fake_settings(revision, **changes),
        snapshot_download=hub.snapshot_download,
        backends={MODEL_TYPE: lambda _folder: backend},
        gpu_available=lambda: False,
    )
