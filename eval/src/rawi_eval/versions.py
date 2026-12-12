"""Metric versions: which scoring rules produced a number.

A score is only comparable with another score made under the same rules.
Every change to the rules gets a new version number here, the old versions
stay available, and every saved score and results table names its version.

Version 1 is the metric of the original bake-off, and its published numbers
are never recalculated under later rules without saying so.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass

from rawi_eval.heritage import GlossaryTerm, distinctive_terms
from rawi_eval.normalise import normalise, normalise_and_joined

ALL_TERMS = "all"
DISTINCTIVE_TERMS = "distinctive"


@dataclass(frozen=True)
class MetricVersion:
    """One set of scoring rules.

    `heritage_scope` says which glossary terms the heritage score counts:
    every term, or only the verified terms the glossary marks distinctive.
    `normaliser` is applied to references and model output alike before
    words and characters are compared.
    """

    number: int
    summary: str
    heritage_scope: str
    normaliser: Callable[[str], str] = normalise


METRIC_VERSIONS: dict[int, MetricVersion] = {
    version.number: version
    for version in (
        MetricVersion(
            number=1,
            summary=(
                "The original bake-off metric. WER and CER over normalised "
                "text. Heritage term accuracy counts every glossary term."
            ),
            heritage_scope=ALL_TERMS,
        ),
        MetricVersion(
            number=2,
            summary=(
                "WER and CER as in version 1. Heritage terms are counted only "
                "for verified glossary terms marked distinctive, so everyday "
                "words cannot flatter the score."
            ),
            heritage_scope=DISTINCTIVE_TERMS,
        ),
        MetricVersion(
            number=3,
            summary=(
                'WER and CER after a standalone "and" (waw) is joined to the '
                "word that follows it, in references and model output alike. "
                "Heritage terms as in version 2."
            ),
            heritage_scope=DISTINCTIVE_TERMS,
            normaliser=normalise_and_joined,
        ),
    )
}

ORIGINAL_METRIC_VERSION = 1
CURRENT_METRIC_VERSION = max(METRIC_VERSIONS)


def metric_version(number: int) -> MetricVersion:
    """The rules of one version. Raises ValueError for an unknown number."""
    try:
        return METRIC_VERSIONS[number]
    except KeyError:
        known = ", ".join(str(key) for key in sorted(METRIC_VERSIONS))
        raise ValueError(
            f"unknown metric version {number!r}. Known versions: {known}"
        ) from None


def heritage_terms(terms: Sequence[GlossaryTerm], number: int) -> list[GlossaryTerm]:
    """The glossary terms a metric version counts for the heritage score."""
    if metric_version(number).heritage_scope == DISTINCTIVE_TERMS:
        return distinctive_terms(terms)
    return list(terms)
