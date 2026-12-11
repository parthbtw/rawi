"""The base models, training data sources and Hugging Face repos.

Every ID and revision here was checked against its source on 11 December
2026. The checks are recorded in docs/research.md. Change one only after
checking it again.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]

# Both corpora are Arabic. Mixat mixes in English words, written in Latin
# letters, and both base models are told the clip is Arabic.
LANGUAGE = "ar"
SAMPLE_RATE = 16_000

# Clips outside these limits are left out of training and of the dev slices.
# The Cohere processor refuses training audio longer than 30 seconds, and
# Whisper cuts every clip at 30 seconds.
MIN_CLIP_SECONDS = 0.5
MAX_CLIP_SECONDS = 30.0
# Whisper's decoder holds this many label tokens. Longer transcripts are left
# out of training for both bases, so both train on the same clips.
WHISPER_LABEL_TOKENS = 448

# Private model repos in Parth's Hugging Face account. The winner repo holds
# only the selected checkpoint. Early checks and trial runs go to the scratch
# repo, each with its own token.
WINNER_REPO = "parthbtw/rawi-emirati-asr"
SCRATCH_REPO = "parthbtw/rawi-emirati-asr-scratch"
WINNER_TOKEN_ENV = "HF_TOKEN_WINNER"
SCRATCH_TOKEN_ENV = "HF_TOKEN_SCRATCH"
READ_TOKEN_ENV = "HF_TOKEN"


@dataclass(frozen=True)
class BaseSpec:
    """One base model to fine-tune. `kind` picks the adapter."""

    key: str
    label: str
    kind: str
    model_id: str
    revision: str
    # Clips per weight update on the 96 GB GPU.
    batch_size: int = 16
    learning_rate: float = 1e-5


@dataclass(frozen=True)
class SourceSpec:
    """One allowed source of training and dev clips.

    `data_files` names the files of the one allowed split, so the files of
    any other split are never listed, downloaded or opened.
    """

    key: str
    label: str
    repo: str
    revision: str
    split: str
    data_files: str
    text_column: str
    duration_column: str
    # What one unit of the duration column is, in seconds.
    duration_unit: float
    id_column: str | None = None
    # Mixat wraps English words in square brackets. The brackets are marks
    # for annotators, not speech, so they are removed from training text.
    strip_brackets: bool = False
    expected_clips: int | None = None
    licence: str = ""


BASES: dict[str, BaseSpec] = {
    spec.key: spec
    for spec in (
        BaseSpec(
            key="cohere-transcribe-2",
            label="Cohere Transcribe 2.0",
            kind="cohere_asr_v2",
            model_id="CohereLabs/cohere-transcribe-2.0",
            revision="e317dfd3fbb332e2478a9d8f6672a5a73731ce6b",
        ),
        BaseSpec(
            key="whisper-large-v3",
            label="Whisper large-v3",
            kind="whisper",
            model_id="openai/whisper-large-v3",
            revision="06f233fe06e710322aca913c1bc4249a0d71fce1",
        ),
    )
}

SOURCES: dict[str, SourceSpec] = {
    spec.key: spec
    for spec in (
        SourceSpec(
            key="mixat_train",
            label="Mixat train",
            # The repo the Mixat authors link from their project page. It
            # holds the train split with corrected transcripts and states
            # the licence. MBZUAI/MIXAT has the same clips but no licence.
            repo="sqrk/mixat-tri",
            revision="ea2f4bbb3f2cc52bfbc7dfcc50cf1a27394f2eed",
            split="train",
            data_files="data/train-*.parquet",
            text_column="transcript",
            duration_column="duration_ms",
            duration_unit=0.001,
            strip_brackets=True,
            expected_clips=3727,
            licence="CC BY-NC-SA 4.0",
        ),
        SourceSpec(
            key="casablanca_uae_validation",
            label="Casablanca Emirati validation",
            repo="UBC-NLP/Casablanca",
            revision="8951b1b88e28c1107142ced57967b8d16350951d",
            split="validation",
            data_files="UAE/validation-*.parquet",
            text_column="transcription",
            duration_column="duration",
            duration_unit=1.0,
            id_column="seg_id",
            expected_clips=813,
            licence="CC BY-NC-ND 4.0",
        ),
    )
}


def clip_id(source: SourceSpec, index: int) -> str:
    """The id of a clip: its source and its row number at the pinned revision."""
    return f"{source.key}-{index:05d}"
