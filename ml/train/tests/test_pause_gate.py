"""The pause gate in the selection: who may be a candidate, and who wins."""

from __future__ import annotations

import json

import pytest

from rawi_train import heritage, pause_check, selection, stages
from rawi_train.pause_check import LOUD, NO_SPEECH, QUIET

MIXAT, CASABLANCA = selection.MIXAT, selection.CASABLANCA
# The unchanged model of every run below: quiet 30, loud 20, no words.
BASE = (30.0, 20.0, 0)
PASSES = (30.0, 20.0, 3)


def _check(quiet: float, loud: float, words: int) -> dict:
    return {
        QUIET: {"joined_wer": quiet, "clips": 40},
        LOUD: {"joined_wer": loud, "clips": 40},
        NO_SPEECH: {"words": words, "clips": 12},
    }


def _run(drive, name, passes, kept, finished=True, heritage_dev=None, **switches):
    """A run folder as a run of today leaves it.

    `passes` maps a step to its dev WER and its pause check (or None for a
    run made before the gate). `kept` is the step whose weights were kept,
    or None when the run kept none. `heritage_dev` maps a step to the WER
    and the terms matched of its heritage dev report, and if the slice was
    another one, to its number of terms and of clips as well.
    """
    run_dir = drive / stages.RUNS / name
    run_dir.mkdir(parents=True)
    records = {}
    for step, (score, check) in passes.items():
        slice_scores = {"wer": 90.0, "cer": 50.0, "joined_wer": score}
        slice_scores["joined_cer"] = 5.0
        record = selection.candidate(
            step=step,
            dev_scores={MIXAT: dict(slice_scores), CASABLANCA: dict(slice_scores)},
            casablanca_on=True,
        )
        record["fingerprint"] = "today"
        if check is not None:
            record[pause_check.CHECK] = _check(*check)
        if heritage_dev and step in heritage_dev:
            wer, matched, *other = heritage_dev[step]
            total, clips = other or (108, 90)
            record[heritage.REPORT] = {
                "wer": wer + 1,
                "cer": 3.0,
                "joined_wer": wer,
                "joined_cer": 3.0,
                "terms_matched": matched,
                "terms_total": total,
                "clips": clips,
            }
        records[step] = record
    lines = [json.dumps(record) for record in records.values()]
    (run_dir / stages.METRICS).write_text("\n".join(lines) + "\n", encoding="utf-8")
    if kept is not None:
        best = {**records[kept], "folder": "best-a", "files": {}}
        (run_dir / stages.BEST).write_text(json.dumps(best), encoding="utf-8")
    run = {
        "run": name,
        "base": "cohere-transcribe-2",
        "kind": "cohere_asr_v2",
        "casablanca_on": True,
        "noise": False,
        "finished": finished,
        "settings": {},
        **switches,
    }
    (run_dir / stages.RUN).write_text(json.dumps(run), encoding="utf-8")
    return run_dir


def test_only_a_checkpoint_that_passes_the_gate_can_win(tmp_path, capsys):
    # "quiet" scores worse on the dev slices and passes the gate. "loose"
    # scores far better and writes words where nobody speaks.
    _run(tmp_path, "quiet", {0: (40.0, BASE), 100: (25.0, PASSES)}, kept=100)
    _run(tmp_path, "loose", {0: (40.0, BASE), 100: (10.0, (30.0, 20.0, 4))}, kept=100)

    chosen = stages.run_select(drive_dir=tmp_path)

    assert chosen["winner"]["run"] == "quiet"
    assert chosen["winner"]["selection_score"] == 25.0
    assert chosen["winner"][pause_check.GATE] == {
        "passed": True,
        "limits": {NO_SPEECH: 3, QUIET: 30.0, LOUD: 20.0},
        "failed": [],
    }
    by_name = {run["run"]: run for run in chosen["runs"]}
    assert by_name["loose"]["best"][pause_check.GATE]["failed"] == [NO_SPEECH]
    assert chosen["pause_gate"] == pause_check.RULE
    assert chosen["pause_word_limit"] == 3
    table = capsys.readouterr().out
    assert "Winner by the rule: quiet at step 100" in table
    assert f"failed: {NO_SPEECH}" in table
    assert table.count("passed") == 1
    # The three numbers of the pause check are in the table, the unchanged
    # model's too.
    assert " 30.00  20.00     3   passed" in table
    assert " 30.00  20.00     4   failed" in table
    assert " 30.00  20.00     0\n" in table
    assert "DRY RUN" not in table
    # Per dev slice: the joined WER, the plain WER, then the joined CER.
    # A run without a heritage dev report shows dashes in those columns.
    assert (
        "100    25.00  90.00   5.00    25.00  90.00   5.00        -       -    30.00"
        in table
    )
    saved = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert saved["winner"]["run"] == "quiet"


@pytest.mark.parametrize(
    ("check", "failed"),
    [
        ((30.01, 20.0, 0), [QUIET]),
        ((30.0, 20.01, 0), [LOUD]),
        ((0.0, 0.0, 4), [NO_SPEECH]),
    ],
)
def test_each_limit_alone_keeps_a_checkpoint_out(tmp_path, capsys, check, failed):
    _run(tmp_path, "only", {0: (40.0, BASE), 100: (10.0, check)}, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None and chosen["slices"] == []
    assert chosen["runs"][0]["best"][pause_check.GATE]["failed"] == failed
    table = capsys.readouterr().out
    assert stages.NO_WINNER in table
    assert "Winner by the rule" not in table
    saved = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert saved["winner"] is None


def test_the_gate_is_worked_out_from_the_numbers_not_from_the_verdict(tmp_path):
    """A record that says it passed, with numbers that do not, is no candidate."""
    run_dir = _run(
        tmp_path, "claims", {0: (40.0, BASE), 100: (10.0, (99.0, 20.0, 0))}, 100
    )
    for name in (stages.BEST, stages.METRICS):
        path = run_dir / name
        lines = [json.loads(line) for line in path.read_text().splitlines() if line]
        for record in lines:
            record[pause_check.GATE] = {"passed": True, "limits": None, "failed": []}
        path.write_text("\n".join(json.dumps(record) for record in lines) + "\n")
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None
    assert chosen["runs"][0]["best"][pause_check.GATE]["failed"] == [QUIET]


def test_a_run_made_before_the_gate_is_listed_and_is_no_candidate(tmp_path, capsys):
    _run(tmp_path, "before", {0: (40.0, None), 100: (10.0, None)}, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None
    best = chosen["runs"][0]["best"]
    assert best["selection_score"] == 10.0
    assert best[pause_check.GATE]["failed"] == [pause_check.NOT_MEASURED]
    table = capsys.readouterr().out
    assert "no pause check" in table and stages.NO_WINNER in table

    # A later run that passes wins, however much better the old one scored.
    _run(tmp_path, "after", {0: (40.0, BASE), 100: (35.0, PASSES)}, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"]["run"] == "after"
    table = capsys.readouterr().out
    # The unchanged model is shown with a pause check when a run has one.
    assert "cohere-transcribe-2 (unchanged)" in table
    assert table.count("(unchanged)") == 1
    assert " 30.00  20.00     0\n" in table


def test_a_checkpoint_without_a_check_of_the_unchanged_model_is_no_candidate(
    tmp_path,
):
    _run(tmp_path, "resumed", {0: (40.0, None), 100: (10.0, (0.0, 0.0, 0))}, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None
    failed = chosen["runs"][0]["best"][pause_check.GATE]["failed"]
    assert failed == [pause_check.NOT_MEASURED]


def test_a_run_that_kept_no_checkpoint_says_why(tmp_path, capsys):
    _run(tmp_path, "kept", {0: (40.0, BASE), 100: (30.0, PASSES)}, kept=100)
    failing = {0: (40.0, BASE), 100: (10.0, (50.0, 20.0, 0))}
    _run(tmp_path, "none", failing, kept=None)
    _run(tmp_path, "going", failing, kept=None, finished=False)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"]["run"] == "kept"
    lines = capsys.readouterr().out.splitlines()
    assert any(
        line.startswith("none") and "no checkpoint passed the pause gate" in line
        for line in lines
    )
    assert any(
        line.startswith("going") and "no scored checkpoint yet" in line
        for line in lines
    )


def test_the_best_step_named_for_a_run_is_one_that_passes(tmp_path, capsys):
    """Step 200 scored best and failed the gate, so it is not what was lost."""
    passes = {
        0: (40.0, BASE),
        100: (30.0, PASSES),
        200: (10.0, (30.0, 20.0, 9)),
    }
    _run(tmp_path, "run", passes, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["runs"][0]["best_by_rule"] == {"step": 100, "selection_score": 30.0}
    assert "were not kept" not in capsys.readouterr().out


def test_a_dry_run_may_open_the_word_limit_and_says_so(tmp_path, capsys):
    noisy = {0: (40.0, (0.0, 0.0, 90)), 100: (30.0, (0.0, 0.0, 400))}
    _run(tmp_path, "tiny", noisy, kept=100)
    assert stages.run_select(drive_dir=tmp_path)["winner"] is None
    capsys.readouterr()
    chosen = stages.run_select(drive_dir=tmp_path, pause_word_limit=1000)
    assert chosen["winner"]["run"] == "tiny"
    assert chosen["pause_word_limit"] == 1000
    assert (
        "DRY RUN: the word limit of the pause gate is 1000" in capsys.readouterr().out
    )
    # The WER limits are not opened by it.
    worse = {0: (40.0, (0.0, 0.0, 0)), 100: (30.0, (0.5, 0.0, 0))}
    _run(tmp_path / "other", "tiny", worse, kept=100)
    chosen = stages.run_select(drive_dir=tmp_path / "other", pause_word_limit=1000)
    assert chosen["winner"] is None


def test_nothing_is_pushed_as_the_winner_when_no_checkpoint_passes(tmp_path):
    _run(tmp_path, "before", {0: (40.0, None), 100: (10.0, None)}, kept=100)
    with pytest.raises(SystemExit, match="there is no winner to push"):
        stages.run_push_winner(
            drive_dir=tmp_path,
            stores_dir=tmp_path / "stores",
            work_dir=tmp_path / "work",
            hub_dir=tmp_path / "hub",
        )
    assert not (tmp_path / "hub").exists()
    assert not (tmp_path / "work").exists()


def test_a_push_to_the_real_repo_cannot_move_the_word_limit(tmp_path, monkeypatch):
    # Nine words where nobody speaks: no candidate at 3, the winner at 1000.
    _run(tmp_path, "loose", {0: (40.0, BASE), 100: (10.0, (30.0, 20.0, 9))}, kept=100)

    def reached(*arguments, **options):
        raise AssertionError("the push went past the check of its word limit")

    monkeypatch.setattr(stages, "winner_hub", reached)
    monkeypatch.setattr(stages, "run_select", reached)
    folders = {"stores_dir": tmp_path / "stores", "work_dir": tmp_path / "work"}
    with pytest.raises(SystemExit, match="always uses the word limit") as stopped:
        stages.run_push_winner(drive_dir=tmp_path, pause_word_limit=1000, **folders)
    assert str(stopped.value) == stages.REAL_PUSH_LIMIT
    assert "limit of the pause gate, 3." in stages.REAL_PUSH_LIMIT
    # Nothing was selected and nothing was written.
    assert not (tmp_path / stages.SELECTION).exists()
    assert not (tmp_path / "work").exists()
    # A limit below the rule's is refused the same way: the rule is not moved.
    with pytest.raises(SystemExit, match="always uses the word limit"):
        stages.run_push_winner(drive_dir=tmp_path, pause_word_limit=0, **folders)

    # At the limit of the rule the real push goes on to the selection, where
    # the loose checkpoint is no candidate.
    monkeypatch.undo()
    monkeypatch.setattr(stages, "winner_hub", reached)
    with pytest.raises(SystemExit, match="there is no winner to push"):
        stages.run_push_winner(drive_dir=tmp_path, **folders)
    chosen = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert chosen["winner"] is None and chosen["pause_word_limit"] == 3

    # A dry run, which pushes to a local folder, may open the limit.
    monkeypatch.setattr(stages, "check_winner_token", reached)
    with pytest.raises(AssertionError, match="went past the check"):
        stages.run_push_winner(
            drive_dir=tmp_path,
            pause_word_limit=1000,
            hub_dir=tmp_path / "hub",
            **folders,
        )
    chosen = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert chosen["winner"]["run"] == "loose"


def test_a_finished_run_with_no_kept_checkpoint_has_nothing_to_push(tmp_path, capsys):
    failing = {0: (40.0, BASE), 100: (10.0, (50.0, 20.0, 0))}
    run_dir = _run(tmp_path, "none", failing, kept=None)
    pushed = stages.run_push_scratch(
        base_key="cohere-transcribe-2",
        run_dir=run_dir,
        work_dir=tmp_path / "work",
        name="runs/none",
        best=True,
        hub_dir=tmp_path / "hub",
    )
    assert pushed["pushed"] is False
    assert stages.NOTHING_KEPT in capsys.readouterr().out
    assert not (tmp_path / "hub").exists()
    # A run that is still going has no best checkpoint yet: that is an error.
    going = _run(tmp_path, "going", failing, kept=None, finished=False)
    with pytest.raises(FileNotFoundError, match="has no best checkpoint"):
        stages.run_push_scratch(
            base_key="cohere-transcribe-2",
            run_dir=going,
            work_dir=tmp_path / "work",
            name="runs/going",
            best=True,
            hub_dir=tmp_path / "hub",
        )


def test_a_long_run_name_does_not_push_its_numbers_out_of_their_columns(
    tmp_path, capsys
):
    long = (
        "cohere-transcribe-2--casablanca-on--noise-off--epochs-4--pauses-on--lr-5e-06"
    )
    _run(tmp_path, long, {0: (40.0, BASE), 100: (25.0, PASSES)}, kept=100)
    _run(tmp_path, "short", {0: (40.0, BASE), 100: (26.0, PASSES)}, kept=100)
    stages.run_select(drive_dir=tmp_path)
    lines = capsys.readouterr().out.splitlines()
    heading = next(line for line in lines if line.startswith("run "))
    rows = [line for line in lines if line.startswith((long, "short"))]
    assert len(rows) == 2
    for row in rows:
        assert row.index(" 100 ") + len(" 100") == heading.index("step") + len("step")
        assert row.index("passed") == heading.index("gate")


def test_a_drive_with_no_run_at_all_is_an_error(tmp_path):
    with pytest.raises(FileNotFoundError, match="There is no run under"):
        stages.run_select(drive_dir=tmp_path)


def test_runs_that_all_kept_nothing_give_a_table_and_no_winner(tmp_path, capsys):
    failing = {0: (40.0, BASE), 100: (10.0, (50.0, 20.0, 0))}
    _run(tmp_path, "none", failing, kept=None)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None
    table = capsys.readouterr().out
    assert "no checkpoint passed the pause gate" in table
    assert stages.NO_WINNER in table


def _two_runs(drive, without, with_heritage, terms=(60, 100), other=()):
    """A run without heritage clips and one with, each with one kept step."""
    base = {0: (40.0, BASE)}
    _run(
        drive,
        "without",
        {**base, 100: (without, PASSES)},
        kept=100,
        heritage_dev={0: (45.0, 70), 100: (40.0, terms[0])},
    )
    _run(
        drive,
        "with--heritage-on",
        {**base, 100: (with_heritage, PASSES)},
        kept=100,
        heritage_dev={0: (45.0, 70), 100: (10.0, terms[1], *other)},
        heritage_on=True,
    )


def test_outside_the_margin_the_heritage_dev_report_is_shown_and_decides_nothing(
    tmp_path, capsys
):
    # "with" trained on heritage clips and writes far more heritage terms.
    # "without" is more than half a point better on the two dev slices.
    _two_runs(tmp_path, 25.0, 25.51)

    chosen = stages.run_select(drive_dir=tmp_path)

    assert chosen["winner"]["run"] == "without"
    assert chosen["winner"]["trained_on_heritage"] is False
    assert chosen["winner"][heritage.REPORT]["terms_matched"] == 60
    assert chosen["winner"][selection.NEAR_TIE]["decided_by"] == selection.BY_SCORE
    assert chosen["stopped"] is None
    by_name = {run["run"]: run for run in chosen["runs"]}
    assert by_name["without"]["heritage_on"] is False
    assert by_name["with--heritage-on"]["heritage_on"] is True
    table = capsys.readouterr().out
    assert "The rule reads the terms for a near tie only" in table
    assert "within 0.5 points of the best selection score" in table
    assert "Heritage dev" in table
    # After the Casablanca cells: the heritage WER and terms, then the pauses.
    assert "5.00    40.00  60/108    30.00  20.00     3   passed" in table
    assert "5.00    10.00 100/108    30.00  20.00     3   passed" in table
    assert "5.00    45.00  70/108    30.00  20.00     0\n" in table
    assert "Winner by the rule: without at step 100" in table
    assert (
        "Near tie rule: No other candidate is within 0.5 points of the best "
        "selection score, so the selection score alone decided."
    ) in table
    assert "distinctive heritage terms\n" not in table


def test_in_a_near_tie_the_run_with_more_heritage_terms_right_wins(tmp_path, capsys):
    # The same two runs, now exactly half a point apart.
    _two_runs(tmp_path, 25.0, 25.5)

    chosen = stages.run_select(drive_dir=tmp_path)

    winner = chosen["winner"]
    assert winner["run"] == "with--heritage-on"
    assert winner["trained_on_heritage"] is True
    assert winner["selection_score"] == pytest.approx(25.5)
    assert winner[heritage.REPORT]["terms_matched"] == 100
    found = winner[selection.NEAR_TIE]
    assert found["decided_by"] == selection.BY_TERMS
    assert found["leader"]["run"] == "without"
    assert [entry["run"] for entry in found["group"]] == [
        "without",
        "with--heritage-on",
    ]
    assert chosen["near_tie_rule"] == selection.NEAR_TIE_RULE
    assert chosen["near_tie_margin"] == 0.5
    saved = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert saved["winner"][selection.NEAR_TIE] == found
    assert saved["near_tie_rule"] == selection.NEAR_TIE_RULE
    table = capsys.readouterr().out
    assert "Winner by the rule: with--heritage-on at step 100" in table
    assert "selection score 25.50" in table
    assert (
        "Near tie rule: 2 candidates are within 0.5 points of the best "
        "selection score. with--heritage-on wrote the most distinctive "
        "heritage terms right on the heritage dev slice (100 of 108), so it wins."
    ) in table
    assert (
        "  without at step 100: selection score 25.00, "
        "60 of 108 distinctive heritage terms\n"
    ) in table
    assert (
        "  with--heritage-on at step 100: selection score 25.50, "
        "100 of 108 distinctive heritage terms\n"
    ) in table
    card = stages._model_card(winner, stages.BASES["cohere-transcribe-2"])
    assert "with--heritage-on wrote the most distinctive heritage terms" in card
    assert "Between candidates within 0.5 points of the best score" in card


def test_a_checkpoint_that_fails_the_gate_is_out_before_the_margin_is_measured(
    tmp_path,
):
    # "loose" has the best dev score and the most heritage terms, and it
    # invents words in silence. It neither leads nor joins the group, so the
    # group is measured from "without".
    _two_runs(tmp_path, 25.0, 25.4)
    _run(
        tmp_path,
        "loose",
        {0: (40.0, BASE), 100: (24.6, (30.0, 20.0, 9))},
        kept=100,
        heritage_dev={100: (10.0, 108)},
    )
    # "far" passes the gate and is within the margin of "loose" only.
    _run(
        tmp_path,
        "far",
        {0: (40.0, BASE), 100: (25.1, PASSES)},
        kept=100,
        heritage_dev={100: (10.0, 70)},
    )
    winner = stages.run_select(drive_dir=tmp_path)["winner"]
    assert winner["run"] == "with--heritage-on"
    found = winner[selection.NEAR_TIE]
    assert found["leader"]["run"] == "without"
    assert [entry["run"] for entry in found["group"]] == [
        "without",
        "far",
        "with--heritage-on",
    ]


def test_a_near_candidate_without_heritage_dev_numbers_is_listed_as_such(
    tmp_path, capsys
):
    _two_runs(tmp_path, 25.0, 25.4)
    _run(tmp_path, "bare", {0: (40.0, BASE), 100: (24.9, PASSES)}, kept=100)
    winner = stages.run_select(drive_dir=tmp_path)["winner"]
    assert winner["run"] == "with--heritage-on"
    assert winner[selection.NEAR_TIE]["leader"]["run"] == "bare"
    table = capsys.readouterr().out
    assert (
        "  bare at step 100: selection score 24.90, "
        "no heritage dev numbers, counted as none right\n"
    ) in table


def test_near_runs_scored_on_different_heritage_clips_name_no_winner(tmp_path, capsys):
    _two_runs(tmp_path, 25.0, 25.4, other=(107, 87))

    chosen = stages.run_select(drive_dir=tmp_path)

    assert chosen["winner"] is None
    assert "with--heritage-on" in chosen["stopped"]
    assert "were not taken on the same clips" in chosen["stopped"]
    saved = json.loads((tmp_path / stages.SELECTION).read_text(encoding="utf-8"))
    assert saved["winner"] is None and saved["stopped"] == chosen["stopped"]
    table = capsys.readouterr().out
    # The table is still shown, so the two runs can be read.
    assert "5.00    10.00 100/107    30.00  20.00     3   passed" in table
    assert "No winner: These candidates are within 0.5 points" in table
    assert "Winner by the rule" not in table
    assert stages.NO_WINNER not in table
    with pytest.raises(SystemExit, match="there is no winner to push"):
        stages.run_push_winner(
            drive_dir=tmp_path,
            stores_dir=tmp_path / "stores",
            work_dir=tmp_path / "work",
            hub_dir=tmp_path / "hub",
        )
    assert not (tmp_path / "hub").exists()


def test_a_winner_trained_on_heritage_clips_says_so(tmp_path):
    base = {0: (40.0, BASE)}
    _run(tmp_path, "without", {**base, 100: (25.0, PASSES)}, kept=100)
    _run(
        tmp_path,
        "with--heritage-on",
        {**base, 100: (24.0, PASSES)},
        kept=100,
        heritage_dev={100: (10.0, 100)},
        heritage_on=True,
    )
    winner = stages.run_select(drive_dir=tmp_path)["winner"]
    assert winner["run"] == "with--heritage-on"
    assert winner["trained_on_heritage"] is True
    assert winner[heritage.REPORT]["joined_wer"] == 10.0
    card = stages._model_card(winner, stages.BASES["cohere-transcribe-2"])
    assert "It was also trained on the synthetic heritage training clips" in card
    assert "not checked by a native speaker" in card
    assert "Heritage dev slice (synthetic): WER 10.0, 100 of 108" in card
    assert "chosen by the selection rule of this project" in card
    assert "No other candidate is within 0.5 points" in card

    other = {**winner, "trained_on_heritage": False, heritage.REPORT: None}
    card = stages._model_card(other, stages.BASES["cohere-transcribe-2"])
    assert "It was not trained on the synthetic heritage clips" in card
    assert "Heritage dev slice" not in card
