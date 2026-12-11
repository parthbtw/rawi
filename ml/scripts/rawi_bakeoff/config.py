"""The test sets and candidate models of the bake-off.

Every ID here was checked against its source on 10 December 2026. The checks
are recorded in docs/research.md. Change an ID only after checking it again.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_GLOSSARY = REPO_ROOT / "packages" / "glossary" / "glossary.json"
DEFAULT_BENCHMARK_MD = REPO_ROOT / "docs" / "benchmark.md"

# The spoken language of both test sets, as each model family wants it named.
ARABIC = "ar"


HUB = "hub"
SAMPLE = "sample"
HERITAGE = "heritage"

# Said wherever the heritage test set appears, so nobody reads its numbers as
# a result on real speech.
HERITAGE_LABEL = "Heritage test (synthetic speech, not checked by a native speaker)"


@dataclass(frozen=True)
class DatasetSpec:
    """One test set.

    `source` says where its clips come from: a Hugging Face dataset repo, the
    built-in sample used by dry runs, or the synthetic heritage test set,
    whose sentences are in ml/heritage and whose audio is on Drive.
    """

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
    source: str = HUB


@dataclass(frozen=True)
class ModelSpec:
    """One model to score. `secret` names the environment variable it needs.

    `key` names the folder its transcripts are saved in, so two models must
    never share one. `revision` is the exact Hugging Face commit of the
    weights. The bake-off baselines were run without a pinned revision, so
    theirs is None. A fine-tuned checkpoint always has one, and it is part of
    the key.
    """

    key: str
    label: str
    kind: str
    model_id: str
    secret: str | None = None
    secret_required: bool = False
    batch_size: int = 1
    revision: str | None = None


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
            source=SAMPLE,
        ),
        DatasetSpec(
            key="heritage_test",
            label=HERITAGE_LABEL,
            repo=None,
            config=None,
            split="test",
            revision=None,
            text_column="text",
            # The size of the frozen test manifest in ml/heritage.
            expected_clips=156,
            source=HERITAGE,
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
# are only for dry runs and tests, so they are never part of "all". The
# heritage test set is synthetic and is only scored when asked for by name.
REAL_DATASETS = ("mixat_test", "casablanca_uae_test")
# The public test splits. A fine-tuned checkpoint is scored on them once, for
# the frozen winner only, and only when the final test scoring is asked for.
PUBLIC_TEST_SETS = REAL_DATASETS
REAL_MODELS = tuple(key for key in MODELS if key != "fake")

# Fine-tuned checkpoints are loaded the same way as the base model they came
# from. The batch sizes match the baselines of each family.
CHECKPOINT_KINDS: dict[str, int] = {
    "whisper": 16,
    "cohere_asr_v2": 8,
    "cohere_asr": 1,
    "fake": 4,
}
CHECKPOINT_PREFIX = "ft"
_REPO_ID = re.compile(r"[A-Za-z0-9][\w.-]*/[A-Za-z0-9][\w.-]*", re.ASCII)
_FULL_REVISION = re.compile(r"[0-9a-f]{40}")


DRY_RUN_SUFFIX = "--dry-run"


def checkpoint_key(repo: str, revision: str) -> str:
    """The run key of a fine-tuned checkpoint: its repo and its revision."""
    return f"{CHECKPOINT_PREFIX}--{repo.replace('/', '--')}--{revision[:12]}"


def checkpoint_spec(
    repo: str, revision: str, kind: str, label: str | None = None
) -> ModelSpec:
    """The model spec of a fine-tuned checkpoint on the Hugging Face Hub.

    The revision must be the full 40 character commit ID, never a branch name
    such as "main". A branch moves when new weights are pushed, and the saved
    transcripts would then belong to a model that can no longer be named.
    """
    repo = repo.strip()
    revision = revision.strip()
    if not _REPO_ID.fullmatch(repo):
        raise ValueError(f"checkpoint repo must look like owner/name, got {repo!r}")
    if not _FULL_REVISION.fullmatch(revision):
        raise ValueError(
            "checkpoint revision must be the full 40 character commit ID of "
            f"the weights on Hugging Face, got {revision!r}"
        )
    if kind not in CHECKPOINT_KINDS:
        choices = ", ".join(key for key in CHECKPOINT_KINDS if key != "fake")
        raise ValueError(f"unknown checkpoint kind {kind!r}. Choose from: {choices}")
    label = (label or "").strip() or f"Fine-tuned {repo}"
    if "|" in label or "\n" in label:
        raise ValueError("checkpoint label must be one line without a | character")
    key = checkpoint_key(repo, revision)
    shown = f"revision {revision[:12]}"
    if kind == "fake":
        # A dry run writes made-up outputs. It gets a key and a label of its
        # own, so its transcripts can never be taken for the checkpoint's.
        key += DRY_RUN_SUFFIX
        shown += ", dry run"
    return ModelSpec(
        key=key,
        label=f"{label} ({shown})",
        kind=kind,
        model_id=repo,
        secret="HF_TOKEN",
        # Fine-tuned weights are kept in a private repo, so the token is needed.
        secret_required=kind != "fake",
        batch_size=CHECKPOINT_KINDS[kind],
        revision=revision,
    )


def model_from_identity(identity: Mapping[str, object]) -> ModelSpec | None:
    """Rebuild the spec of a saved run from its identity file.

    Used to score and list runs of fine-tuned checkpoints, which are not in
    MODELS. Returns None when the identity does not hold what a spec needs.
    """
    try:
        return ModelSpec(
            key=str(identity["model"]),
            label=str(identity["model_label"]),
            kind=str(identity["kind"]),
            model_id=str(identity["model_id"]),
            revision=identity.get("revision") or None,
        )
    except KeyError:
        return None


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
