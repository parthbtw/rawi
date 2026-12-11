"""Heritage term accuracy.

Of the glossary terms present in the reference transcripts, the share that
also appear in the model's transcripts, after normalisation. A term counts
as present when its main spelling or any listed variant occurs as whole
words. Each occurrence in a reference is one chance to score: if a reference
says a term twice and the model writes it once, that is one match out of two.

Arabic attaches short particles to the next word ("and", "the", "with",
"for", "like"). A term therefore also matches when its first word carries one
of those prefixes. Suffixes are not stripped, so plural or possessive forms
only match when the glossary lists them as variants.

Everyday words such as the words for dates or majlis are easy for any model
and would flatter the score. The glossary marks each term as distinctive or
not, and `distinctive_terms` keeps the terms the headline number is reported
on: distinctive ones whose glossary entry is verified.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

from rawi_eval.normalise import normalise

_ALEF = "\N{ARABIC LETTER ALEF}"
_LAM = "\N{ARABIC LETTER LAM}"
_ARTICLE = _ALEF + _LAM  # al, "the"
_CONJUNCTIONS = "\N{ARABIC LETTER WAW}" + "\N{ARABIC LETTER FEH}"  # wa, fa
_PREPOSITIONS = (
    "\N{ARABIC LETTER BEH}" + "\N{ARABIC LETTER KAF}" + _LAM  # bi, ka, li
)

# Optional conjunction, then either li fused with the article ("lil") or an
# optional preposition followed by an optional article.
_PREFIX = f"[{_CONJUNCTIONS}]?(?:{_LAM}{_LAM}|[{_PREPOSITIONS}]?(?:{_ARTICLE})?)"
# For spellings that already start with the article: li fuses with it and the
# alef drops, so "al X" is written "lil X".
_FUSED_ARTICLE_PREFIX = f"[{_CONJUNCTIONS}]?{_LAM}{_LAM}"


@dataclass(frozen=True)
class GlossaryTerm:
    """One glossary entry, with the fields the metric needs.

    `distinctive` is the glossary's own flag: true for heritage vocabulary
    that general speech rarely uses, false for everyday words. `verified` is
    false for an entry the glossary still marks as needing review.
    """

    id: str
    term: str
    variants: tuple[str, ...] = ()
    distinctive: bool = False
    verified: bool = True


@dataclass(frozen=True)
class TermCount:
    matched: int
    total: int


@dataclass(frozen=True)
class HeritageTermAccuracy:
    """`accuracy` is matched / total, or None when no reference has a term."""

    accuracy: float | None
    matched: int
    total: int
    per_term: dict[str, TermCount] = field(default_factory=dict)


def load_glossary(path: str | Path) -> list[GlossaryTerm]:
    """Read glossary.json and return the fields the metric needs.

    An entry without a `distinctive` flag counts as not distinctive, so a
    glossary that predates the flag can never inflate the distinctive score.
    """
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return [
        GlossaryTerm(
            id=entry["id"],
            term=entry["term"],
            variants=tuple(entry.get("variants", ())),
            distinctive=entry.get("distinctive") is True,
            verified=entry.get("status", "verified") == "verified",
        )
        for entry in data["terms"]
    ]


def distinctive_terms(terms: Sequence[GlossaryTerm]) -> list[GlossaryTerm]:
    """The terms the distinctive score is reported on.

    A term counts when the glossary marks it distinctive and its entry is
    verified. Entries that still need review are left out, because a wrong
    spelling there would add chances that no model can score.
    """
    return [term for term in terms if term.distinctive and term.verified]


def _term_pattern(
    term: GlossaryTerm, *, allow_prefixes: bool
) -> re.Pattern[str] | None:
    forms = {normalise(form) for form in (term.term, *term.variants)}
    forms.discard("")
    if not forms:
        return None
    alternatives: list[str] = []
    # Longest first, so a longer spelling wins over a shorter one it contains.
    for form in sorted(forms, key=lambda value: (-len(value), value)):
        escaped = re.escape(form)
        if not allow_prefixes:
            alternatives.append(escaped)
            continue
        alternatives.append(_PREFIX + escaped)
        if form.startswith(_ARTICLE) and len(form) > len(_ARTICLE):
            rest = re.escape(form[len(_ARTICLE) :])
            alternatives.append(_FUSED_ARTICLE_PREFIX + rest)
    return re.compile(r"(?<!\S)(?:" + "|".join(alternatives) + r")(?!\S)")


def heritage_term_accuracy(
    references: Sequence[str],
    hypotheses: Sequence[str],
    terms: Sequence[GlossaryTerm],
    *,
    allow_prefixes: bool = True,
) -> HeritageTermAccuracy:
    """Score how many reference occurrences of glossary terms the model kept."""
    if isinstance(references, str) or isinstance(hypotheses, str):
        raise TypeError("references and hypotheses must be sequences of strings")
    if len(references) != len(hypotheses):
        raise ValueError(
            f"got {len(references)} references but {len(hypotheses)} hypotheses"
        )
    patterns = [
        (term.id, pattern)
        for term in terms
        if (pattern := _term_pattern(term, allow_prefixes=allow_prefixes)) is not None
    ]
    matched_by_term: dict[str, int] = {}
    total_by_term: dict[str, int] = {}
    for reference, hypothesis in zip(references, hypotheses, strict=True):
        reference = normalise(reference)
        hypothesis = normalise(hypothesis)
        for term_id, pattern in patterns:
            in_reference = len(pattern.findall(reference))
            if in_reference == 0:
                continue
            in_hypothesis = len(pattern.findall(hypothesis))
            total_by_term[term_id] = total_by_term.get(term_id, 0) + in_reference
            matched_by_term[term_id] = matched_by_term.get(term_id, 0) + min(
                in_reference, in_hypothesis
            )
    total = sum(total_by_term.values())
    matched = sum(matched_by_term.values())
    return HeritageTermAccuracy(
        accuracy=matched / total if total else None,
        matched=matched,
        total=total,
        per_term={
            term_id: TermCount(matched_by_term[term_id], count)
            for term_id, count in total_by_term.items()
        },
    )
