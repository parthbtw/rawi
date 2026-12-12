"""Scoring tools for the Rawi benchmark.

Every metric normalises its inputs with `normalise` first, so scores from
different models are compared on the same footing.
"""

from rawi_eval.heritage import (
    GlossaryTerm,
    HeritageTermAccuracy,
    TermCount,
    distinctive_terms,
    heritage_term_accuracy,
    load_glossary,
)
from rawi_eval.metrics import ErrorRate, EvalResult, cer, evaluate, wer
from rawi_eval.normalise import join_standalone_and, normalise, normalise_and_joined
from rawi_eval.versions import (
    CURRENT_METRIC_VERSION,
    METRIC_VERSIONS,
    ORIGINAL_METRIC_VERSION,
    MetricVersion,
    heritage_terms,
    metric_version,
)

__all__ = [
    "CURRENT_METRIC_VERSION",
    "METRIC_VERSIONS",
    "ORIGINAL_METRIC_VERSION",
    "ErrorRate",
    "EvalResult",
    "GlossaryTerm",
    "HeritageTermAccuracy",
    "MetricVersion",
    "TermCount",
    "cer",
    "distinctive_terms",
    "evaluate",
    "heritage_term_accuracy",
    "heritage_terms",
    "join_standalone_and",
    "load_glossary",
    "metric_version",
    "normalise",
    "normalise_and_joined",
    "wer",
]
