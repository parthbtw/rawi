"""The selection rule, declared before the first run. See ml/train/SELECTION.md.

The winner is the checkpoint with the lowest average of its dev WER on the
Mixat dev slice and the Casablanca dev slice. If Casablanca is switched off
for a run, the Mixat dev slice alone decides. Bases and checkpoints are
chosen by this rule and nothing else.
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


def rule_slices(casablanca_on: bool) -> tuple[str, ...]:
    """The dev slices that decide, for a run with or without Casablanca."""
    return (MIXAT, CASABLANCA) if casablanca_on else (MIXAT,)


def selection_score(
    dev_scores: Mapping[str, Mapping[str, float]], casablanca_on: bool
) -> float:
    """The number the rule compares: lower is better."""
    slices = rule_slices(casablanca_on)
    return sum(float(dev_scores[name]["wer"]) for name in slices) / len(slices)


def _order(candidate: Mapping[str, object]) -> tuple[float, float, int, str]:
    # An exact tie in the score is settled by the same slices' average CER,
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
) -> dict[str, object]:
    """One checkpoint with the numbers the rule needs."""
    slices = rule_slices(casablanca_on)
    return {
        "run": run,
        "step": step,
        "casablanca_on": casablanca_on,
        "selection_score": selection_score(dev_scores, casablanca_on),
        "tie_break_cer": sum(float(dev_scores[name]["cer"]) for name in slices)
        / len(slices),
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


def across_runs(best_of_runs: Sequence[Mapping[str, object]]) -> Mapping[str, object]:
    """The winner among the best checkpoints of several runs.

    Every run reports both dev slices, whether or not it trained on
    Casablanca, because the Casablanca dev slice is held out of every run. So
    runs are compared on the average of both slices. Only when every run had
    Casablanca switched off does the Mixat dev slice alone decide.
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
        )
        for entry in best_of_runs
    ]
    return pick(rescored)
