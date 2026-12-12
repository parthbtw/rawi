"""Scoring saved transcripts with the rawi_eval package.

Scores are always worked out from the saved transcripts, so they can be
redone at any time, for example under a newer metric version, without
running a model again. Every score names the metric version that made it.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import asdict
from datetime import UTC, datetime

from rawi_bakeoff.config import DatasetSpec, ModelSpec
from rawi_eval import (
    ORIGINAL_METRIC_VERSION,
    GlossaryTerm,
    cer,
    evaluate,
    heritage_term_accuracy,
    heritage_terms,
    metric_version,
    wer,
)
from rawi_eval.metrics import ErrorRate

# Letters the normaliser does not fold into their Arabic twins. A model that
# writes them is marked wrong on words a reader would call right, so each
# score file counts them and a high count is a reason to look closer.
_LOOKALIKES = {
    "farsi_yeh": "\N{ARABIC LETTER FARSI YEH}",
    "keheh": "\N{ARABIC LETTER KEHEH}",
}


def _error_rate(rate: ErrorRate) -> dict:
    return {
        **asdict(rate),
        "errors": rate.errors,
        "reference_length": rate.reference_length,
    }


def _lookalikes(texts: Sequence[str]) -> dict[str, int]:
    return {
        name: sum(text.count(letter) for text in texts)
        for name, letter in _LOOKALIKES.items()
    }


def is_done(record: dict | None) -> bool:
    """True when a clip has a saved transcript and no error."""
    return record is not None and not record.get("error")


def transcripts_fingerprint(records: Sequence[dict]) -> str:
    """A hash of everything in the saved transcripts that a score is made from.

    Two sets of transcripts with the same fingerprint give the same scores
    under one metric version and one glossary. The order of the records and
    the wording of an error message do not change it.
    """
    rows = sorted(
        (
            [
                record["clip_id"],
                record["reference"],
                record.get("extra_references") or {},
                "" if record.get("error") else record.get("hypothesis", ""),
                bool(record.get("error")),
            ]
            for record in records
        ),
        key=lambda row: row[0],
    )
    text = json.dumps(rows, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def changes_the_text(version: int) -> bool:
    """Whether a version compares other text than the original bake-off did.

    Such a version changes WER and CER, so its scores also carry the plain
    numbers, under the original rules, and every table shows both.
    """
    original = metric_version(ORIGINAL_METRIC_VERSION).normaliser
    return metric_version(version).normaliser is not original


def score_run(
    dataset: DatasetSpec,
    model: ModelSpec,
    records: Sequence[dict],
    terms: Sequence[GlossaryTerm],
    *,
    requested_clips: int | None,
    expected_clips: int | None,
    version: int,
) -> dict:
    """Score one model on one test set from its saved transcript records.

    `terms` is the whole glossary. The metric version decides which terms
    count for the heritage score. A clip whose transcription failed counts as
    an empty transcript, so a model is never flattered by the clips it could
    not handle.
    """
    rules = metric_version(version)
    counted = heritage_terms(terms, version)
    records = sorted(records, key=lambda record: record["index"])
    references = [record["reference"] for record in records]
    hypotheses = [
        "" if record.get("error") else record.get("hypothesis", "")
        for record in records
    ]
    failed = sum(1 for record in records if record.get("error"))
    result = evaluate(references, hypotheses, terms, metric_version=version)
    strict = heritage_term_accuracy(
        references, hypotheses, counted, allow_prefixes=False
    )

    alternates: dict[str, dict] = {}
    for column in dataset.extra_reference_columns:
        alternate = [
            (record.get("extra_references") or {}).get(column, "") for record in records
        ]
        if any(alternate):
            alternates[column] = {
                "wer": _error_rate(wer(alternate, hypotheses, metric_version=version)),
                "cer": _error_rate(cer(alternate, hypotheses, metric_version=version)),
            }

    plain: dict[str, dict] = {}
    if changes_the_text(version):
        # The same transcripts under the rules the bake-off was published
        # with, so no table shows the newer number without the older one.
        plain = {
            "plain": {
                "metric_version": ORIGINAL_METRIC_VERSION,
                "wer": _error_rate(wer(references, hypotheses)),
                "cer": _error_rate(cer(references, hypotheses)),
            }
        }

    complete = (
        failed == 0
        and len(records) > 0
        and (expected_clips is None or len(records) >= expected_clips)
    )
    return {
        "metric_version": version,
        "dataset": dataset.key,
        "dataset_label": dataset.label,
        "model": model.key,
        "model_label": model.label,
        "model_id": model.model_id,
        "model_revision": model.revision,
        "clips": len(records),
        "clips_failed": failed,
        "transcripts_sha256": transcripts_fingerprint(records),
        "requested_clips": requested_clips,
        "complete": complete,
        "audio_seconds": round(
            sum(record.get("duration_s") or 0.0 for record in records), 1
        ),
        "wer": _error_rate(result.wer),
        "cer": _error_rate(result.cer),
        **plain,
        "heritage": {
            # Which glossary terms were counted: "all", or "distinctive" for
            # the verified terms the glossary marks distinctive.
            "scope": rules.heritage_scope,
            "terms_counted": len(counted),
            "accuracy": result.heritage.accuracy,
            "matched": result.heritage.matched,
            "total": result.heritage.total,
            "per_term": {
                term_id: asdict(count)
                for term_id, count in sorted(result.heritage.per_term.items())
            },
            # The same metric without the attached particles ("and", "the",
            # "with"...). A large gap from `accuracy` points at short terms
            # matching inside longer words.
            "accuracy_without_prefixes": strict.accuracy,
            "matched_without_prefixes": strict.matched,
            "total_without_prefixes": strict.total,
        },
        "alternate_references": alternates,
        "lookalike_letters": {
            "reference": _lookalikes(references),
            "hypothesis": _lookalikes(hypotheses),
        },
        "glossary_terms": len(terms),
        "scored_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
