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
from rawi_eval.normalise import normalise

__all__ = [
    "ErrorRate",
    "EvalResult",
    "GlossaryTerm",
    "HeritageTermAccuracy",
    "TermCount",
    "cer",
    "distinctive_terms",
    "evaluate",
    "heritage_term_accuracy",
    "load_glossary",
    "normalise",
    "wer",
]
