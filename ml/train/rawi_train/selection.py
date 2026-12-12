"""The selection rule. See ml/train/SELECTION.md, which also dates its changes.

The winner is the checkpoint with the lowest average of its dev WER on the
Mixat dev slice and the Casablanca dev slice. If Casablanca is switched off
for a run, the Mixat dev slice alone decides. Bases and checkpoints are
chosen by this rule and nothing else.

Since 12 December 2026 the WER the rule compares is the joined WER of metric
version 3, in which a standalone "and" is joined to the word that follows
it. The plain WER is kept beside it in every record and table.

Since the same day the rule has one more part, the near tie rule. Between
the kept checkpoints of different runs, those within 0.5 points of the best
selection score are told apart by the distinctive heritage terms they wrote
correctly on the heritage dev slice. `near_tie` applies it. Inside one run
the selection score alone ranks the steps, as before.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence

MIXAT = "mixat_train"
CASABLANCA = "casablanca_uae_validation"
RULE = (
    "The winner is the checkpoint with the lowest average of its dev WER on "
    "the Mixat dev slice and the Casablanca dev slice. If Casablanca is "
    "switched off for a run, the Mixat dev slice alone decides. Bases and "
    "checkpoints are chosen by this rule and nothing else."
)
# The metric the rule reads: `rawi_eval` metric version 3.
METRIC_VERSION = 3
METRIC = (
    'WER here is the joined WER of metric version 3: a standalone "and" is '
    "joined to the word that follows it, in references and model output "
    "alike, before words are compared."
)
JOINED_WER = "joined_wer"
JOINED_CER = "joined_cer"
PLAIN_WER = "wer"

# The near tie rule, added on 12 December 2026. The margin is in points of
# the selection score, and a difference of exactly the margin is inside it.
NEAR_TIE_MARGIN = 0.5
NEAR_TIE_RULE = (
    "If two candidates that pass the pause gate are within 0.5 points of each "
    "other on the selection score, the one with more distinctive heritage "
    "terms right on the heritage dev slice wins. Outside that margin the "
    "selection score alone decides."
)
# Where a dev pass records the heritage dev numbers, beside the dev scores,
# and the two numbers of that record the near tie rule reads.
HERITAGE_DEV = "heritage_dev"
TERMS_MATCHED = "terms_matched"
TERMS_TOTAL = "terms_total"
HERITAGE_CLIPS = "clips"
NEAR_TIE = "near_tie"
BY_SCORE = "selection score"
BY_TERMS = "heritage terms"


class PlainScoresError(ValueError):
    """Raised when dev scores hold only the plain WER of before the change."""


class HeritageSliceError(ValueError):
    """Raised when near candidates were not scored on the same heritage dev slice."""


def _joined(scores: Mapping[str, float], name: str, field: str) -> float:
    if field not in scores:
        raise PlainScoresError(
            f"The dev scores of {name} were made before the rule read the "
            "joined WER. Score the saved dev transcripts again first."
        )
    return float(scores[field])


def _average(
    dev_scores: Mapping[str, Mapping[str, float]], casablanca_on: bool, field: str
) -> float:
    slices = rule_slices(casablanca_on)
    if field == PLAIN_WER:
        return sum(float(dev_scores[name][field]) for name in slices) / len(slices)
    return sum(_joined(dev_scores[name], name, field) for name in slices) / len(slices)


def rule_slices(casablanca_on: bool) -> tuple[str, ...]:
    """The dev slices that decide, for a run with or without Casablanca."""
    return (MIXAT, CASABLANCA) if casablanca_on else (MIXAT,)


def selection_score(
    dev_scores: Mapping[str, Mapping[str, float]], casablanca_on: bool
) -> float:
    """The number the rule compares, the average joined dev WER: lower is better."""
    return _average(dev_scores, casablanca_on, JOINED_WER)


def _order(candidate: Mapping[str, object]) -> tuple[float, float, int, str]:
    # An exact tie in the score is settled by the same slices' average joined CER,
    # then by the earlier step, then by the run name, so the outcome is
    # never left to chance.
    return (
        float(candidate["selection_score"]),
        float(candidate["tie_break_cer"]),
        int(candidate["step"]),
        str(candidate.get("run", "")),
    )


def candidate(
    *,
    step: int,
    dev_scores: Mapping[str, Mapping[str, float]],
    casablanca_on: bool,
    run: str = "",
    heritage_dev: Mapping[str, object] | None = None,
) -> dict[str, object]:
    """One checkpoint with the numbers the rule needs.

    `plain_score` is the same average over the plain WER. It is recorded for
    the table and never compared. `heritage_dev` is the heritage dev record
    of the checkpoint, which only the near tie rule reads.
    """
    report = {} if heritage_dev is None else {HERITAGE_DEV: dict(heritage_dev)}
    return {
        **report,
        "run": run,
        "step": step,
        "casablanca_on": casablanca_on,
        "metric_version": METRIC_VERSION,
        "selection_score": selection_score(dev_scores, casablanca_on),
        "tie_break_cer": _average(dev_scores, casablanca_on, JOINED_CER),
        "plain_score": _average(dev_scores, casablanca_on, PLAIN_WER),
        "dev_scores": {name: dict(scores) for name, scores in dev_scores.items()},
    }


def pick(candidates: Sequence[Mapping[str, object]]) -> Mapping[str, object]:
    """The winner among checkpoints scored by the same slices."""
    if not candidates:
        raise ValueError("There is no checkpoint to choose from.")
    if len({bool(entry["casablanca_on"]) for entry in candidates}) > 1:
        raise ValueError(
            "These checkpoints were scored by different dev slices. Compare "
            "them with `across_runs`, which scores every run the same way."
        )
    return min(candidates, key=_order)


def _millionths(score: object) -> int:
    # Scores are compared as recorded, not as the table prints them. Slice
    # scores are recorded to two decimals, so a selection score is a multiple
    # of 0.005 points. Counting in whole millionths of a point keeps every
    # recorded digit and leaves nothing to how a fraction is stored: 23.9
    # minus 23.4 is exactly the margin.
    return round(float(score) * 1_000_000)  # type: ignore[arg-type]


def _terms_right(entry: Mapping[str, object]) -> int:
    # A candidate with no heritage dev record counts as having none right.
    report = entry.get(HERITAGE_DEV)
    return int(report[TERMS_MATCHED]) if report else 0  # type: ignore[index]


def _shown(entry: Mapping[str, object]) -> dict[str, object]:
    report = entry.get(HERITAGE_DEV) or {}
    return {
        "run": entry["run"],
        "step": entry["step"],
        "selection_score": entry["selection_score"],
        TERMS_MATCHED: report.get(TERMS_MATCHED),  # type: ignore[attr-defined]
        TERMS_TOTAL: report.get(TERMS_TOTAL),  # type: ignore[attr-defined]
    }


def near_tie(candidates: Sequence[Mapping[str, object]]) -> dict[str, object]:
    """The winner among candidates scored by the same slices, near ties included.

    The leader is the candidate `pick` names: the lowest selection score.
    The group is the leader and every candidate whose score is at most
    `NEAR_TIE_MARGIN` above the leader's. Only the distance to the leader
    counts, so a candidate close to a member of the group and far from the
    leader is outside. In the group the most distinctive heritage terms
    right on the heritage dev slice wins. Candidates that share that count
    are told apart as `pick` does: the lower selection score first.

    The count is only comparable when it was taken on the same slice, so
    candidates of one group whose heritage dev records differ in their
    number of terms or clips stop the selection.
    """
    leader = pick(candidates)
    best = _millionths(leader["selection_score"])
    margin = _millionths(NEAR_TIE_MARGIN)
    group = sorted(
        (
            entry
            for entry in candidates
            if _millionths(entry["selection_score"]) - best <= margin
        ),
        key=_order,
    )
    slices = {
        (int(report[TERMS_TOTAL]), int(report[HERITAGE_CLIPS]))  # type: ignore[index]
        for report in (entry.get(HERITAGE_DEV) for entry in group)
        if report
    }
    if len(group) > 1 and len(slices) > 1:
        names = ", ".join(str(entry["run"]) for entry in group)
        raise HeritageSliceError(
            f"These candidates are within {NEAR_TIE_MARGIN} points of each "
            "other, and their heritage dev numbers were not taken on the same "
            f"clips: {names}. Their heritage terms cannot be compared."
        )
    most = max(_terms_right(entry) for entry in group)
    sharing = [entry for entry in group if _terms_right(entry) == most]
    winner = sharing[0]
    total = next(iter(slices))[0] if slices else None
    if len(group) == 1:
        decided_by = BY_SCORE
        reason = (
            f"No other candidate is within {NEAR_TIE_MARGIN} points of the "
            "best selection score, so the selection score alone decided."
        )
    elif len(sharing) == 1:
        decided_by = BY_TERMS
        reason = (
            f"{len(group)} candidates are within {NEAR_TIE_MARGIN} points of "
            f"the best selection score. {winner['run']} wrote the most "
            f"distinctive heritage terms right on the heritage dev slice "
            f"({most} of {total}), so it wins."
        )
    else:
        decided_by = BY_SCORE
        reason = (
            f"{len(group)} candidates are within {NEAR_TIE_MARGIN} points of "
            f"the best selection score. {len(sharing)} of them share the most "
            f"distinctive heritage terms right on the heritage dev slice "
            f"({most}), so the better selection score decided between them."
        )
    record = {
        "margin": NEAR_TIE_MARGIN,
        "leader": _shown(leader),
        "group": [_shown(entry) for entry in group],
        "decided_by": decided_by,
        "reason": reason,
    }
    return {**winner, NEAR_TIE: record}


def across_runs(best_of_runs: Sequence[Mapping[str, object]]) -> Mapping[str, object]:
    """The winner among the best checkpoints of several runs.

    Every run reports both dev slices, whether or not it trained on
    Casablanca, because the Casablanca dev slice is held out of every run. So
    runs are compared on the average of both slices. Only when every run had
    Casablanca switched off does the Mixat dev slice alone decide.

    The near tie rule applies here and only here. What it found is under
    `NEAR_TIE` in the winner that comes back.
    """
    if not best_of_runs:
        raise ValueError("There is no finished run to choose from.")
    casablanca_on = any(bool(entry["casablanca_on"]) for entry in best_of_runs)
    rescored = [
        candidate(
            step=int(entry["step"]),
            dev_scores=entry["dev_scores"],  # type: ignore[arg-type]
            casablanca_on=casablanca_on,
            run=str(entry["run"]),
            heritage_dev=entry.get(HERITAGE_DEV),  # type: ignore[arg-type]
        )
        for entry in best_of_runs
    ]
    return near_tie(rescored)
