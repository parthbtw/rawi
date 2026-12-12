"""The heritage set's sentences and voices, and the checks that guard them.

Two manifests live in ml/heritage, one JSON object per line:

    {"id": "ht-001", "text": "<sentence>", "voices": ["<voice name>"]}

`test_manifest.jsonl` is the test set. It is frozen: its SHA-256 is recorded
in `test_manifest.sha256` and a test fails if the file changes.
`train_manifest.jsonl` is extra training data. No sentence and no voice may
appear in both, which `problems` checks.

Each sentence is spoken once per listed voice. One spoken sentence is a clip.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from rawi_eval import GlossaryTerm, distinctive_terms, heritage_term_accuracy, normalise

REPO_ROOT = Path(__file__).resolve().parents[3]
HERITAGE_DIR = REPO_ROOT / "ml" / "heritage"
DEFAULT_GLOSSARY = REPO_ROOT / "packages" / "glossary" / "glossary.json"

TEST = "test"
TRAIN = "train"
SETS = (TEST, TRAIN)


@dataclass(frozen=True)
class Sentence:
    id: str
    text: str
    voices: tuple[str, ...]


@dataclass(frozen=True)
class ClipSpec:
    """One sentence spoken by one voice."""

    clip_id: str
    sentence_id: str
    voice: str
    text: str

    @property
    def filename(self) -> str:
        return f"{self.clip_id}.wav"


def manifest_path(name: str, root: Path = HERITAGE_DIR) -> Path:
    if name not in SETS:
        raise ValueError(f"unknown set: {name}. Choose from: {', '.join(SETS)}")
    return root / f"{name}_manifest.jsonl"


def load_manifest(name: str, root: Path = HERITAGE_DIR) -> list[Sentence]:
    sentences = []
    path = manifest_path(name, root)
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
            sentences.append(
                Sentence(id=row["id"], text=row["text"], voices=tuple(row["voices"]))
            )
        except (json.JSONDecodeError, KeyError, TypeError) as error:
            raise ValueError(
                f"{path.name} line {number} is malformed: {error}"
            ) from error
    return sentences


def load_voices(root: Path = HERITAGE_DIR) -> dict:
    """The voice lists: {"provider": ..., "test": [...], "train": [...]}."""
    return json.loads((root / "voices.json").read_text(encoding="utf-8"))


def clips(sentences: Sequence[Sentence]) -> list[ClipSpec]:
    """Every clip of a manifest, in order."""
    return [
        ClipSpec(
            clip_id=f"{sentence.id}__{voice}",
            sentence_id=sentence.id,
            voice=voice,
            text=sentence.text,
        )
        for sentence in sentences
        for voice in sentence.voices
    ]


def digest(name: str, root: Path = HERITAGE_DIR) -> str:
    """SHA-256 of a manifest file, as hexadecimal."""
    return hashlib.sha256(manifest_path(name, root).read_bytes()).hexdigest()


def frozen_digest(root: Path = HERITAGE_DIR) -> str:
    """The recorded SHA-256 of the frozen test manifest."""
    return (root / "test_manifest.sha256").read_text(encoding="utf-8").strip()


def distinctive_in(text: str, terms: Sequence[GlossaryTerm]) -> dict[str, int]:
    """How often each distinctive glossary term occurs in a sentence."""
    found = heritage_term_accuracy([text], [text], distinctive_terms(terms))
    return {term_id: count.total for term_id, count in found.per_term.items()}


def problems(
    test: Sequence[Sentence],
    train: Sequence[Sentence],
    voices: dict,
    terms: Sequence[GlossaryTerm],
) -> list[str]:
    """Everything wrong with the two manifests. An empty list means sound."""
    found: list[str] = []
    test_voices = set(voices["test"])
    train_voices = set(voices["train"])
    for voice in sorted(test_voices & train_voices):
        found.append(f"voice {voice} is listed for both the test and the training set")

    for name, sentences, allowed in (
        (TEST, test, test_voices),
        (TRAIN, train, train_voices),
    ):
        seen_ids: set[str] = set()
        seen_texts: dict[str, str] = {}
        for sentence in sentences:
            if sentence.id in seen_ids:
                found.append(f"{name}: id {sentence.id} is used twice")
            seen_ids.add(sentence.id)
            text = normalise(sentence.text)
            if not text:
                found.append(f"{name}: {sentence.id} has no text")
            elif text in seen_texts:
                found.append(
                    f"{name}: {sentence.id} repeats the sentence of {seen_texts[text]}"
                )
            seen_texts.setdefault(text, sentence.id)
            if not sentence.voices:
                found.append(f"{name}: {sentence.id} has no voice")
            if len(set(sentence.voices)) != len(sentence.voices):
                found.append(f"{name}: {sentence.id} lists a voice twice")
            for voice in sentence.voices:
                if voice not in allowed:
                    found.append(
                        f"{name}: {sentence.id} uses voice {voice}, which is not "
                        f"in the {name} voice list"
                    )
            if not distinctive_in(sentence.text, terms):
                found.append(f"{name}: {sentence.id} has no distinctive glossary term")

    train_texts = {normalise(sentence.text): sentence.id for sentence in train}
    for sentence in test:
        twin = train_texts.get(normalise(sentence.text))
        if twin is not None:
            found.append(
                f"sentence {sentence.id} of the test set is also in the training "
                f"set as {twin}"
            )
    used_in_test = {voice for sentence in test for voice in sentence.voices}
    used_in_train = {voice for sentence in train for voice in sentence.voices}
    for voice in sorted(used_in_test & used_in_train):
        found.append(f"voice {voice} speaks in both the test and the training set")
    return found


def coverage(
    sentences: Sequence[Sentence], terms: Sequence[GlossaryTerm]
) -> dict[str, int]:
    """Occurrences of each distinctive term over a whole manifest."""
    totals: dict[str, int] = {}
    for sentence in sentences:
        for term_id, count in distinctive_in(sentence.text, terms).items():
            totals[term_id] = totals.get(term_id, 0) + count
    return totals
