"""Clips a model transcribed with every distinctive heritage term right.

The app plays a few sample clips, and at least one of them must be known to
show a heritage term the listener can tap. A term can only be tapped when
the live model writes it the way the glossary spells it. This module lists,
from saved transcripts, the clips where a model did that, shortest first.

Nothing here trains, tunes or chooses a model. The list only says which
clips are safe to offer as samples.
"""

from __future__ import annotations

from collections.abc import Sequence

from rawi_bakeoff.scoring import is_done
from rawi_bakeoff.store import ResultStore
from rawi_eval import GlossaryTerm, distinctive_terms, heritage_term_accuracy


def term_hits(
    store: ResultStore,
    dataset_key: str,
    model_key: str,
    terms: Sequence[GlossaryTerm],
    *,
    top: int = 10,
) -> list[dict]:
    """The shortest clips whose distinctive terms the model all wrote.

    A clip counts when its reference holds at least one distinctive glossary
    term and the model's transcript holds every one of them.
    """
    counted = distinctive_terms(terms)
    hits = []
    records = sorted(
        store.load_records(dataset_key, model_key).values(),
        key=lambda record: record["index"],
    )
    for record in records:
        if not is_done(record):
            continue
        reference = record["reference"]
        hypothesis = record.get("hypothesis", "")
        found = heritage_term_accuracy([reference], [hypothesis], counted)
        if found.total == 0 or found.matched < found.total:
            continue
        hits.append(
            {
                "clip_id": record["clip_id"],
                "seconds": record.get("duration_s"),
                "terms": sorted(found.per_term),
                "reference": reference,
                "hypothesis": hypothesis,
            }
        )
    hits.sort(key=lambda hit: (hit["seconds"] is None, hit["seconds"] or 0.0))
    return hits[:top]


def hits_text(model_label: str, dataset_label: str, hits: Sequence[dict]) -> str:
    """The list as plain lines for a terminal or a notebook."""
    lines = [f"== {model_label} on {dataset_label} =="]
    if not hits:
        lines.append("  No clip had every distinctive term written right.")
    for hit in hits:
        seconds = "?" if hit["seconds"] is None else f"{hit['seconds']:.1f}"
        lines += [
            f"  {hit['clip_id']}  {seconds} s, terms: {', '.join(hit['terms'])}",
            f"    said:  {hit['reference']}",
            f"    wrote: {hit['hypothesis']}",
        ]
    return "\n".join(lines)
