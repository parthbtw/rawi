"""The test sets and candidate models of the bake-off.

Every ID here was checked against its source on 10 December 2026. The checks
are recorded in docs/research.md. Change an ID only after checking it again.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_GLOSSARY = REPO_ROOT / "packages" / "glossary" / "glossary.json"
DEFAULT_BENCHMARK_MD = REPO_ROOT / "docs" / "benchmark.md"

# The spoken language of both test sets, as each model family wants it named.
ARABIC = "ar"


@dataclass(frozen=True)
class DatasetSpec:
    """One test set. `repo` is None for the built-in sample used by dry runs."""

    key: str
    label: str
    repo: str | None
    config: str | None
    split: str
    revision: str | None
    text_column: str
    id_column: str | None = None
    extra_reference_columns: tuple[str, ...] = ()
    # Columns where square brackets are annotation marks to delete. Mixat wraps
    # the English words of mixed speech in brackets. In its Arabic letter
    # version the brackets sit inside words, so they are removed without
    # leaving a space. In the main Latin letter version they are left alone
    # and the shared normaliser turns them into word breaks.
    unbracketed_columns: tuple[str, ...] = ()
    expected_clips: int | None = None


@dataclass(frozen=True)
class ModelSpec:
    """One candidate. `secret` names the environment variable it needs."""

    key: str
    label: str
    kind: str
    model_id: str
    secret: str | None = None
    secret_required: bool = False
    batch_size: int = 1


DATASETS: dict[str, DatasetSpec] = {
    spec.key: spec
    for spec in (
        DatasetSpec(
            key="mixat_test",
            label="Mixat test",
            # MBZUAI/MIXAT holds only the train split. The test split is in
            # the repo the Mixat authors link from their project page.
            repo="sqrk/mixat-tri",
            config=None,
            split="test",
            revision="ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed",
            text_column="transcript",
            extra_reference_columns=("transliteration",),
            unbracketed_columns=("transliteration",),
            expected_clips=1585,
        ),
        DatasetSpec(
            key="casablanca_uae_test",
            label="Casablanca Emirati test",
            repo="UBC-NLP/Casablanca",
            config="UAE",
            split="test",
            revision="8951b1b88e28c1107142ced57967b8d16350951d",
            text_column="transcription",
            id_column="seg_id",
            expected_clips=813,
        ),
        DatasetSpec(
            key="sample",
            label="Built-in sample (dry run)",
            repo=None,
            config=None,
            split="test",
            revision=None,
            text_column="transcript",
            extra_reference_columns=("transliteration",),
            unbracketed_columns=("transliteration",),
            expected_clips=6,
        ),
    )
}

MODELS: dict[str, ModelSpec] = {
    spec.key: spec
    for spec in (
        ModelSpec(
            key="cohere-transcribe-arabic",
            label="Cohere Transcribe Arabic 07-2026",
            kind="cohere_asr",
            model_id="CohereLabs/cohere-transcribe-arabic-07-2026",
            secret="HF_TOKEN",
            secret_required=True,
        ),
        ModelSpec(
            key="cohere-transcribe-2",
            label="Cohere Transcribe 2.0",
            kind="cohere_asr_v2",
            model_id="CohereLabs/cohere-transcribe-2.0",
            secret="HF_TOKEN",
            batch_size=8,
        ),
        ModelSpec(
            key="cohere-transcribe-2-nano",
            label="Cohere Transcribe 2.0 Nano",
            kind="cohere_asr_v2",
            model_id="CohereLabs/cohere-transcribe-2.0-nano",
            secret="HF_TOKEN",
            batch_size=8,
        ),
        ModelSpec(
            key="whisper-large-v3",
            label="Whisper large-v3",
            kind="whisper",
            model_id="openai/whisper-large-v3",
            secret="HF_TOKEN",
            batch_size=16,
        ),
        ModelSpec(
            key="whisper-large-v3-turbo",
            label="Whisper large-v3-turbo",
            kind="whisper",
            model_id="openai/whisper-large-v3-turbo",
            secret="HF_TOKEN",
            batch_size=16,
        ),
        ModelSpec(
            key="openai-gpt-transcribe",
            label="OpenAI gpt-transcribe (API)",
            kind="openai",
            model_id="gpt-transcribe",
            secret="OPENAI_API_KEY",
            secret_required=True,
            batch_size=8,
        ),
        ModelSpec(
            key="gemini-3.5-transcribe",
            label="Gemini 3.5 Transcribe (API)",
            kind="gemini",
            model_id="gemini-3.5-transcribe",
            secret="GEMINI_API_KEY",
            secret_required=True,
            batch_size=8,
        ),
        ModelSpec(
            key="fake",
            label="Fake model (dry run)",
            kind="fake",
            model_id="fake",
            batch_size=4,
        ),
    )
}

# What `--datasets all` and `--models all` mean. The sample and the fake model
# are only for dry runs and tests, so they are never part of "all".
REAL_DATASETS = ("mixat_test", "casablanca_uae_test")
REAL_MODELS = tuple(key for key in MODELS if key != "fake")


def resolve_keys(
    requested: str, known: dict[str, object], default: tuple[str, ...], what: str
) -> list[str]:
    """Turn a comma separated list, or the word "all", into known keys."""
    if requested.strip() == "all":
        return list(default)
    keys = [key.strip() for key in requested.split(",") if key.strip()]
    unknown = [key for key in keys if key not in known]
    if unknown or not keys:
        choices = ", ".join(known)
        raise ValueError(
            f"unknown {what}: {', '.join(unknown)}. Choose from: {choices}"
        )
    return keys
