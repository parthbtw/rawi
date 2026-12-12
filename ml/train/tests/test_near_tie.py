"""The near tie rule: heritage terms decide between runs within 0.5 points."""

from __future__ import annotations

from pathlib import Path

import pytest

from rawi_train import selection
from rawi_train.selection import BY_SCORE, BY_TERMS, CASABLANCA, MIXAT, NEAR_TIE


def _slices(mixat, casablanca, cer=5.0):
    """Dev scores as a run records them: two decimals, joined beside plain."""
    return {
        MIXAT: {"wer": 90.0, "cer": 50.0, "joined_wer": mixat, "joined_cer": cer},
        CASABLANCA: {
            "wer": 90.0,
            "cer": 50.0,
            "joined_wer": casablanca,
            "joined_cer": cer,
        },
    }


def _report(terms, total=108, clips=90, wer=20.0):
    return {
        "wer": wer + 1,
        "cer": 3.0,
        "joined_wer": wer,
        "joined_cer": 3.0,
        "terms_matched": terms,
        "terms_total": total,
        "clips": clips,
    }


def _run(name, score, terms=None, *, step=100, on=True, slices=None, **report):
    """The kept checkpoint of a run, both slices at `score` unless given."""
    return selection.candidate(
        step=step,
        dev_scores=slices or _slices(score, score),
        casablanca_on=on,
        run=name,
        heritage_dev=None if terms is None else _report(terms, **report),
    )


def _names(found):
    return [entry["run"] for entry in found[NEAR_TIE]["group"]]


def test_outside_the_margin_the_selection_score_alone_decides():
    leader = _run("leader", 23.0, 10)
    rich = _run("rich", 23.51, 100)
    found = selection.near_tie([rich, leader])
    assert found["run"] == "leader"
    assert _names(found) == ["leader"]
    assert found[NEAR_TIE]["decided_by"] == BY_SCORE
    assert "No other candidate is within 0.5 points" in found[NEAR_TIE]["reason"]
    assert found[NEAR_TIE]["margin"] == selection.NEAR_TIE_MARGIN == 0.5


def test_inside_the_margin_more_heritage_terms_right_wins():
    leader = _run("leader", 23.0, 10)
    rich = _run("rich", 23.4, 100)
    found = selection.near_tie([leader, rich])
    assert found["run"] == "rich"
    assert found["selection_score"] == pytest.approx(23.4)
    assert _names(found) == ["leader", "rich"]
    record = found[NEAR_TIE]
    assert record["decided_by"] == BY_TERMS
    assert record["leader"]["run"] == "leader"
    assert record["group"][1]["terms_matched"] == 100
    assert record["group"][1]["terms_total"] == 108
    assert "rich wrote the most distinctive heritage terms right" in record["reason"]
    assert "(100 of 108)" in record["reason"]


def test_fewer_terms_right_never_wins_a_near_tie():
    leader = _run("leader", 23.0, 100)
    poor = _run("poor", 23.1, 10)
    found = selection.near_tie([poor, leader])
    assert found["run"] == "leader"
    # The leader won on the terms, not because nobody was near.
    assert _names(found) == ["leader", "poor"]
    assert found[NEAR_TIE]["decided_by"] == BY_TERMS


def test_a_difference_of_exactly_the_margin_is_inside():
    # 23.44 and 23.94 as runs record them: averages of two decimal slice
    # scores. The computer stores the difference as a hair more than 0.5,
    # and it still counts as exactly the margin.
    leader = _run("leader", 0, 10, slices=_slices(15.0, 31.88))
    rich = _run("rich", 0, 100, slices=_slices(15.5, 32.38))
    assert rich["selection_score"] - leader["selection_score"] > 0.5
    assert selection.near_tie([leader, rich])["run"] == "rich"
    # And one the computer stores as a hair less.
    leader = _run("leader", 0, 10, slices=_slices(15.07, 31.55))
    rich = _run("rich", 0, 100, slices=_slices(15.57, 32.05))
    assert rich["selection_score"] - leader["selection_score"] < 0.5
    assert selection.near_tie([leader, rich])["run"] == "rich"
    for low, high in ((23.4, 23.9), (10.1, 10.6), (0.1, 0.6), (33.3, 33.8)):
        pair = [_run("leader", low, 10), _run("rich", high, 100)]
        assert selection.near_tie(pair)["run"] == "rich", (low, high)


def test_the_margin_is_compared_on_the_recorded_scores_not_the_printed_ones():
    # The smallest step a recorded selection score can take is 0.005 points.
    # 23.905 is 0.505 above 23.4. Rounded to the two decimals of the table,
    # or to one, it would look like 0.5 or less.
    leader = _run("leader", 0, 10, slices=_slices(21.75, 25.05))
    over = _run("over", 0, 100, slices=_slices(22.26, 25.55))
    assert over["selection_score"] == pytest.approx(23.905)
    found = selection.near_tie([leader, over])
    assert found["run"] == "leader"
    assert _names(found) == ["leader"]
    # And a score a little under the margin stays inside, however it prints.
    under = _run("under", 0, 100, slices=_slices(22.24, 25.55))
    assert selection.near_tie([leader, under])["run"] == "under"
    # A score that is not on that grid is still compared as it stands.
    barely = _run("barely", 23.5004, 100)
    whole = _run("whole", 23.0, 10)
    assert selection.near_tie([whole, barely])["run"] == "whole"


def test_only_the_distance_to_the_leader_counts_so_near_ties_do_not_chain():
    # "far" is within the margin of "near" and not of the leader. It has the
    # most terms right and is still outside.
    leader = _run("leader", 23.0, 50)
    near = _run("near", 23.4, 60)
    far = _run("far", 23.8, 70)
    for order in ([leader, near, far], [far, near, leader], [near, far, leader]):
        found = selection.near_tie(order)
        assert found["run"] == "near"
        assert _names(found) == ["leader", "near"]


def test_with_three_near_candidates_the_most_terms_right_wins():
    leader = _run("leader", 23.0, 50)
    most = _run("most", 23.2, 70)
    edge = _run("edge", 23.5, 60)
    found = selection.near_tie([edge, leader, most])
    assert found["run"] == "most"
    assert _names(found) == ["leader", "most", "edge"]
    assert "3 candidates are within 0.5 points" in found[NEAR_TIE]["reason"]


def test_a_tie_on_the_terms_goes_to_the_better_selection_score():
    leader = _run("leader", 23.0, 60)
    same = _run("same", 23.3, 60)
    fewer = _run("fewer", 23.4, 50)
    found = selection.near_tie([fewer, same, leader])
    assert found["run"] == "leader"
    assert found[NEAR_TIE]["decided_by"] == BY_SCORE
    assert "2 of them share the most" in found[NEAR_TIE]["reason"]
    assert "(60)" in found[NEAR_TIE]["reason"]

    # Two that share the most terms and are both behind the leader.
    leader = _run("leader", 23.0, 50)
    second = _run("second", 23.2, 70)
    third = _run("third", 23.4, 70)
    found = selection.near_tie([third, leader, second])
    assert found["run"] == "second"
    assert found[NEAR_TIE]["decided_by"] == BY_SCORE


def test_a_tie_on_terms_and_score_is_settled_as_an_exact_tie_always_was():
    first = selection.candidate(
        step=100,
        dev_scores=_slices(23.2, 23.2, cer=5.0),
        casablanca_on=True,
        run="a",
        heritage_dev=_report(70),
    )
    lower_cer = selection.candidate(
        step=100,
        dev_scores=_slices(23.2, 23.2, cer=4.0),
        casablanca_on=True,
        run="b",
        heritage_dev=_report(70),
    )
    leader = _run("leader", 23.0, 50)
    assert selection.near_tie([first, lower_cer, leader])["run"] == "b"
    earlier = _run("z", 23.2, 70, step=50)
    assert selection.near_tie([first, earlier, leader])["run"] == "z"
    by_name = _run("0", 23.2, 70)
    assert selection.near_tie([first, by_name, leader])["run"] == "0"


def test_a_candidate_without_heritage_dev_numbers_counts_as_none_right():
    bare_leader = _run("bare", 23.0)
    one = _run("one", 23.4, 1)
    found = selection.near_tie([bare_leader, one])
    assert found["run"] == "one"
    assert found[NEAR_TIE]["group"][0]["terms_matched"] is None

    none = _run("none", 23.4, 0)
    found = selection.near_tie([bare_leader, none])
    assert found["run"] == "bare"
    assert found[NEAR_TIE]["decided_by"] == BY_SCORE

    bare_near = _run("near", 23.1)
    scored_leader = _run("scored", 23.0, 0)
    assert selection.near_tie([bare_near, scored_leader])["run"] == "scored"
    found = selection.near_tie([bare_leader, bare_near])
    assert found["run"] == "bare"
    assert "(0)" in found[NEAR_TIE]["reason"]


@pytest.mark.parametrize("other", [{"total": 107}, {"clips": 87}])
def test_near_candidates_scored_on_different_heritage_clips_stop_the_choice(other):
    leader = _run("leader", 23.0, 50)
    odd = _run("odd", 23.4, 60, **other)
    with pytest.raises(selection.HeritageSliceError, match="leader, odd"):
        selection.near_tie([leader, odd])
    # Outside the margin its terms are never read, so it stops nothing,
    # with or without a near tie among the others.
    far = _run("far", 23.6, 60, **other)
    assert selection.near_tie([leader, far])["run"] == "leader"
    near = _run("near", 23.4, 60)
    assert selection.near_tie([leader, near, far])["run"] == "near"


def test_only_the_count_of_terms_is_read_from_the_heritage_dev_numbers():
    # More terms right with a worse heritage WER still wins the near tie, and
    # nothing but the heritage dev record is looked at.
    leader = _run("leader", 23.0, 50, wer=5.0)
    rich = _run("rich", 23.4, 51, wer=60.0)
    assert selection.near_tie([leader, rich])["run"] == "rich"
    dressed = dict(leader, heritage_test={"terms_matched": 191}, terms_matched=191)
    dressed["dev_scores"] = {
        name: dict(scores, terms_matched=500)
        for name, scores in leader["dev_scores"].items()
    }
    assert selection.near_tie([dressed, rich])["run"] == "rich"


def test_the_terms_are_read_from_the_record_a_dev_pass_writes():
    # The names a run writes to Drive, spelled out, so a renamed key cannot
    # make every run look as if it had no heritage dev numbers.
    def kept(name, score, matched):
        entry = _run(name, score)
        entry["heritage_dev"] = {
            "joined_wer": 20.0,
            "terms_matched": matched,
            "terms_total": 108,
            "clips": 90,
        }
        return entry

    found = selection.across_runs([kept("leader", 23.0, 10), kept("rich", 23.4, 100)])
    assert found["run"] == "rich"
    assert found["near_tie"]["group"][1] == {
        "run": "rich",
        "step": 100,
        "selection_score": pytest.approx(23.4),
        "terms_matched": 100,
        "terms_total": 108,
    }


def test_inside_one_run_the_selection_score_alone_ranks_the_steps():
    best = _run("", 23.0, 10, step=400)
    rich = _run("", 23.1, 100, step=800)
    assert selection.pick([rich, best]) is best
    assert NEAR_TIE not in selection.pick([rich, best])


def test_runs_are_scored_by_the_same_slices_before_the_margin_is_applied():
    # Inside its own run "off" was ranked on Mixat alone, at 25.8. Against a
    # run that trained on Casablanca it stands at 32.9, far from 26.0.
    off = _run("off", 0, 100, on=False, slices=_slices(25.8, 40.0))
    on = _run("on", 26.0, 10)
    assert off["selection_score"] == pytest.approx(25.8)
    winner = selection.across_runs([off, on])
    assert winner["run"] == "on"
    assert _names(winner) == ["on"]

    # With Casablanca off in every run the margin is in Mixat points.
    first = _run("first", 0, 10, on=False, slices=_slices(15.0, 80.0))
    second = _run("second", 0, 100, on=False, slices=_slices(15.5, 20.0))
    winner = selection.across_runs([first, second])
    assert winner["run"] == "second"
    assert winner["selection_score"] == pytest.approx(15.5)
    third = _run("third", 0, 100, on=False, slices=_slices(15.51, 20.0))
    assert selection.across_runs([first, third])["run"] == "first"


def test_the_heritage_dev_numbers_survive_the_rescoring_between_runs():
    leader = _run("leader", 23.0, 10)
    rich = _run("rich", 23.4, 100)
    winner = selection.across_runs([leader, rich])
    assert winner["run"] == "rich"
    assert winner[selection.HERITAGE_DEV]["terms_matched"] == 100
    assert winner[NEAR_TIE]["group"][0]["terms_matched"] == 10
    # A candidate that never had the numbers gets none made up.
    assert selection.HERITAGE_DEV not in selection.across_runs([_run("bare", 23.0)])


def test_the_near_tie_rule_in_the_code_is_the_one_in_the_document():
    document = Path(selection.__file__).resolve().parents[1] / "SELECTION.md"
    text = " ".join(document.read_text(encoding="utf-8").split())
    assert selection.NEAR_TIE_RULE in text
    assert f"within {selection.NEAR_TIE_MARGIN} points" in selection.NEAR_TIE_RULE
    assert "12 December 2026: near ties and the heritage dev slice" in text
    assert "The heritage test set is never used to choose." in text
    # What the rule does in practice is said in plain words, twice: under
    # the rule and in its dated entry.
    plain = (
        "The heritage run is preferred when it is within 0.5 points on the "
        "selection score. The heritage dev slice shares voices with its "
        "training clips, so that comparison favours it by design"
    )
    assert text.count(plain) == 2
