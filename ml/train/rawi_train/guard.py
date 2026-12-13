"""The lock that keeps the two test splits out of training.

The Mixat test split and the Casablanca Emirati test split are never used to
train, tune or choose a model. This package can only open the sources listed
in `config.SOURCES`, and each of those names the files of one allowed split.
Anything else is refused before a single file is listed or downloaded.

The heritage test set (ml/heritage/test_manifest.jsonl, 156 sentences in the
two UAE voices) is locked out the same way. Its audio is never read here.
Its manifest is opened only to know what to refuse: `check_heritage_clip`
raises for any clip that carries one of its sentence ids, one of its
sentences or one of its voices.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from rawi_eval import normalise
from rawi_train.config import REPO_ROOT, SOURCES, SourceSpec

HERITAGE_TEST_MANIFEST = REPO_ROOT / "ml" / "heritage" / "test_manifest.jsonl"

# Lower case (repo, split) pairs that must never be opened here.
FORBIDDEN_SPLITS: frozenset[tuple[str, str]] = frozenset(
    {
        ("sqrk/mixat-tri", "test"),
        ("mbzuai/mixat", "test"),
        ("ubc-nlp/casablanca", "test"),
    }
)


class ForbiddenSplitError(RuntimeError):
    """Raised when code tries to open data that training must never see."""


def check_source(source: SourceSpec) -> None:
    """Raise unless `source` is exactly one of the allowed training sources."""
    allowed = SOURCES.get(source.key)
    if allowed is None or allowed != source:
        raise ForbiddenSplitError(
            f"{source.repo} ({source.split}) is not an allowed training source. "
            "Allowed sources are listed in rawi_train/config.py."
        )
    check_load_arguments(source.repo, source.split, source.data_files)


def check_load_arguments(repo: str, split: str, data_files: str) -> None:
    """Raise if these arguments could reach a test split."""
    split_name = split.strip().lower()
    files = data_files.strip().lower()
    if (repo.strip().lower(), split_name) in FORBIDDEN_SPLITS:
        raise ForbiddenSplitError(f"The {split} split of {repo} is scored only.")
    if "test" in split_name or "test" in files:
        raise ForbiddenSplitError(
            f"Refusing to open split {split!r} with files {data_files!r} of {repo}: "
            "training and dev code never loads a test split."
        )
    if not files or files in {"*", "**"} or files.startswith("*"):
        raise ForbiddenSplitError(
            f"The files of {repo} must name one split, got {data_files!r}."
        )


@dataclass(frozen=True)
class HeritageTestSet:
    """What the heritage test set holds, so it can be refused."""

    ids: frozenset[str]
    # The sentences after the scoring normalisation, so a copy with other
    # punctuation or diacritics is still known.
    texts: frozenset[str]
    voices: frozenset[str]


def heritage_test_set(manifest: Path = HERITAGE_TEST_MANIFEST) -> HeritageTestSet:
    """Read the ids, sentences and voices of the heritage test manifest."""
    rows = [
        json.loads(line)
        for line in manifest.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    return HeritageTestSet(
        ids=frozenset(row["id"] for row in rows),
        texts=frozenset(normalise(row["text"]) for row in rows),
        voices=frozenset(voice for row in rows for voice in row["voices"]),
    )


def check_heritage_clip(
    locked: HeritageTestSet, clip_id: str, sentence_id: str, voice: str, text: str
) -> None:
    """Raise if a heritage clip offered for training is of the test set."""
    if (
        sentence_id in locked.ids
        or voice in locked.voices
        or normalise(text) in locked.texts
    ):
        raise ForbiddenSplitError(
            f"{clip_id} belongs to the heritage test set, which is never "
            "trained on. Give the folder of the heritage training set."
        )
