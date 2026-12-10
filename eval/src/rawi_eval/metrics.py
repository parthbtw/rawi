"""Word error rate, character error rate and the combined evaluation."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import jiwer

from rawi_eval.heritage import (
    GlossaryTerm,
    HeritageTermAccuracy,
    heritage_term_accuracy,
)
from rawi_eval.normalise import normalise


@dataclass(frozen=True)
class ErrorRate:
    """An error rate over a whole test set.

    `rate` is (substitutions + deletions + insertions) / reference_length,
    pooled over every scored pair. It is None when no pair could be scored.
    Pairs whose reference is empty after normalisation are skipped, because
    an error rate against an empty reference is undefined.
    """

    rate: float | None
    substitutions: int
    deletions: int
    insertions: int
    hits: int
    pairs_scored: int
    pairs_skipped: int

    @property
    def errors(self) -> int:
        return self.substitutions + self.deletions + self.insertions

    @property
    def reference_length(self) -> int:
        return self.hits + self.substitutions + self.deletions


@dataclass(frozen=True)
class EvalResult:
    wer: ErrorRate
    cer: ErrorRate
    heritage: HeritageTermAccuracy


def _normalised_pairs(
    references: Sequence[str], hypotheses: Sequence[str]
) -> tuple[list[str], list[str], int]:
    if isinstance(references, str) or isinstance(hypotheses, str):
        raise TypeError("references and hypotheses must be sequences of strings")
    if len(references) != len(hypotheses):
        raise ValueError(
            f"got {len(references)} references but {len(hypotheses)} hypotheses"
        )
    kept_references: list[str] = []
    kept_hypotheses: list[str] = []
    skipped = 0
    for reference, hypothesis in zip(references, hypotheses, strict=True):
        reference = normalise(reference)
        if not reference:
            skipped += 1
            continue
        kept_references.append(reference)
        kept_hypotheses.append(normalise(hypothesis))
    return kept_references, kept_hypotheses, skipped


def _error_rate(
    references: Sequence[str], hypotheses: Sequence[str], *, characters: bool
) -> ErrorRate:
    kept_references, kept_hypotheses, skipped = _normalised_pairs(
        references, hypotheses
    )
    if not kept_references:
        return ErrorRate(None, 0, 0, 0, 0, 0, skipped)
    if characters:
        output = jiwer.process_characters(kept_references, kept_hypotheses)
        rate = output.cer
    else:
        output = jiwer.process_words(kept_references, kept_hypotheses)
        rate = output.wer
    return ErrorRate(
        rate=rate,
        substitutions=output.substitutions,
        deletions=output.deletions,
        insertions=output.insertions,
        hits=output.hits,
        pairs_scored=len(kept_references),
        pairs_skipped=skipped,
    )


def wer(references: Sequence[str], hypotheses: Sequence[str]) -> ErrorRate:
    """Word error rate over normalised text, pooled across all pairs."""
    return _error_rate(references, hypotheses, characters=False)


def cer(references: Sequence[str], hypotheses: Sequence[str]) -> ErrorRate:
    """Character error rate over normalised text, pooled across all pairs.

    Spaces between words count as characters.
    """
    return _error_rate(references, hypotheses, characters=True)


def evaluate(
    references: Sequence[str],
    hypotheses: Sequence[str],
    terms: Sequence[GlossaryTerm],
) -> EvalResult:
    """Score one model on one test set with all three metrics."""
    return EvalResult(
        wer=wer(references, hypotheses),
        cer=cer(references, hypotheses),
        heritage=heritage_term_accuracy(references, hypotheses, terms),
    )
