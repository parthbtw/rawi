"""The selection rule: lowest average dev WER, and nothing else."""

from __future__ import annotations

import pytest

from rawi_train import selection
from rawi_train.selection import CASABLANCA, MIXAT


def _scores(mixat, casablanca, mixat_cer=5.0, casablanca_cer=9.0, plain=None):
    """Dev scores as a run records them. The numbers given are the joined ones.

    The plain WER and CER are set far off, so a rule that read them would
    choose differently and fail these tests.
    """
    plain_mixat, plain_casablanca = plain or (100.0 - mixat, 100.0 - casablanca)
    return {
        MIXAT: {
            "wer": plain_mixat,
            "cer": 50.0 - mixat_cer,
            "joined_wer": mixat,
            "joined_cer": mixat_cer,
        },
        CASABLANCA: {
            "wer": plain_casablanca,
            "cer": 50.0 - casablanca_cer,
            "joined_wer": casablanca,
            "joined_cer": casablanca_cer,
        },
    }


def _candidate(step, mixat, casablanca, on=True, run="", **cer):
    return selection.candidate(
        step=step,
        dev_scores=_scores(mixat, casablanca, **cer),
        casablanca_on=on,
        run=run,
    )


def test_the_score_is_the_average_dev_wer_of_both_slices():
    assert selection.selection_score(_scores(16.0, 36.0), True) == pytest.approx(26.0)


def test_with_casablanca_switched_off_the_mixat_dev_slice_alone_decides():
    assert selection.rule_slices(False) == (MIXAT,)
    assert selection.selection_score(_scores(16.0, 36.0), False) == pytest.approx(16.0)
    better_on_mixat = _candidate(1, 15.0, 80.0, on=False)
    better_on_average = _candidate(2, 16.0, 30.0, on=False)
    assert selection.pick([better_on_mixat, better_on_average]) is better_on_mixat


def test_the_lowest_average_wins_even_when_one_slice_is_worse():
    low_mixat = _candidate(1, 14.0, 40.0)
    low_average = _candidate(2, 16.0, 36.0)
    assert selection.pick([low_mixat, low_average]) is low_average


def test_nothing_but_dev_wer_enters_the_score():
    plain = _candidate(1, 16.0, 36.0)
    dressed = dict(plain, heritage_term_accuracy=99.0, test_wer=1.0, loss=0.01)
    dressed["dev_scores"] = {
        name: dict(scores, insertions=500, clips=3)
        for name, scores in plain["dev_scores"].items()
    }
    worse = _candidate(2, 16.1, 36.0)
    assert selection.pick([worse, dressed]) is dressed
    assert selection.pick([worse, plain]) is plain


def test_an_exact_tie_is_settled_by_cer_then_the_earlier_step_then_the_run_name():
    first = _candidate(4, 16.0, 36.0, run="b", mixat_cer=5.0)
    lower_cer = _candidate(8, 16.0, 36.0, run="b", mixat_cer=4.0)
    assert selection.pick([first, lower_cer]) is lower_cer
    later = _candidate(8, 16.0, 36.0, run="b")
    assert selection.pick([later, first]) is first
    other_run = _candidate(4, 16.0, 36.0, run="a")
    assert selection.pick([first, other_run]) is other_run


def test_checkpoints_scored_by_different_slices_are_not_compared_directly():
    with pytest.raises(ValueError, match="different dev slices"):
        selection.pick([_candidate(1, 16.0, 36.0), _candidate(1, 16.0, 36.0, on=False)])
    with pytest.raises(ValueError):
        selection.pick([])


def test_runs_are_compared_on_both_slices_when_any_run_trained_on_casablanca():
    # Inside its own run this checkpoint was chosen on Mixat alone. Against
    # a run with Casablanca switched on it is judged on both slices.
    off = _candidate(6, 15.0, 50.0, on=False, run="off")
    on = _candidate(6, 16.0, 36.0, on=True, run="on")
    winner = selection.across_runs([off, on])
    assert winner["run"] == "on"
    assert winner["casablanca_on"] is True
    assert winner["selection_score"] == pytest.approx(26.0)


def test_when_every_run_had_casablanca_off_mixat_alone_decides_across_runs():
    first = _candidate(6, 15.0, 50.0, on=False, run="first")
    second = _candidate(6, 16.0, 36.0, on=False, run="second")
    winner = selection.across_runs([first, second])
    assert winner["run"] == "first"
    assert winner["selection_score"] == pytest.approx(15.0)
    with pytest.raises(ValueError):
        selection.across_runs([])


def test_the_rule_in_the_code_is_the_rule_in_the_document():
    from pathlib import Path

    document = Path(selection.__file__).resolve().parents[1] / "SELECTION.md"
    text = " ".join(document.read_text(encoding="utf-8").split())
    assert selection.RULE in text
    assert selection.METRIC in text
    # The one change to the rule is dated in the document.
    assert "12 December 2026: the rule reads the joined WER" in text
