"""The command line: how a run is named and where its files go."""

from __future__ import annotations

import json

import pytest

from rawi_train import stages
from rawi_train.cli import main, run_name
from rawi_train.config import BASES, SCRATCH_REPO

COHERE = "cohere-transcribe-2"


def test_a_run_at_the_usual_learning_rate_keeps_the_name_it_always_had():
    usual = BASES[COHERE].learning_rate
    name = f"{COHERE}--casablanca-on--noise-off--epochs-4"
    assert run_name(COHERE, "on", "off", 4) == name
    assert run_name(COHERE, "on", "off", 4, None) == name
    assert run_name(COHERE, "on", "off", 4, usual) == name


def test_another_learning_rate_is_spelled_out_in_the_run_name():
    assert run_name(COHERE, "on", "off", 4, 5e-6) == (
        f"{COHERE}--casablanca-on--noise-off--epochs-4--lr-5e-06"
    )
    # Two rates that are close still get two folders.
    assert run_name(COHERE, "on", "off", 4, 5e-6) != run_name(
        COHERE, "on", "off", 4, 5.0000001e-6
    )


def test_the_pauses_switch_is_spelled_out_in_the_run_name_only_when_on():
    name = f"{COHERE}--casablanca-on--noise-off--epochs-4"
    assert run_name(COHERE, "on", "off", 4, None, "off") == name
    assert run_name(COHERE, "on", "off", 4, None, "on") == f"{name}--pauses-on"
    assert run_name(COHERE, "on", "off", 4, 5e-6, "on") == (
        f"{name}--pauses-on--lr-5e-06"
    )
    assert run_name(COHERE, "on", "on", 8, None, "on") == (
        f"{COHERE}--casablanca-on--noise-on--epochs-8--pauses-on"
    )


def test_the_word_limit_of_the_pause_gate_opens_for_dry_runs_only(
    tmp_path, monkeypatch
):
    def reached(**options):
        raise AssertionError("the step started")

    monkeypatch.setattr(stages, "run_train", reached)
    monkeypatch.setattr(stages, "run_select", reached)
    run = ("--base", COHERE, "--stores", tmp_path, "--drive-dir", tmp_path)
    # A real training run, which has no --tiny-dir, cannot open the limit.
    with pytest.raises(SystemExit, match="for dry runs with tiny models only"):
        main(["train", *map(str, run), "--pause-word-limit", "1000000"])
    # Naming the limit of the rule itself is not opening it.
    with pytest.raises(AssertionError, match="the step started"):
        main(["train", *map(str, run), "--pause-word-limit", "3"])
    assert not (tmp_path / stages.RUNS).exists()

    # A real push of the winner, which has no --hub-dir, cannot either.
    push = ("--drive-dir", tmp_path, "--stores", tmp_path, "--work-dir", tmp_path)
    with pytest.raises(SystemExit, match="always uses the word limit"):
        main(["push-winner", *map(str, push), "--pause-word-limit", "1000000"])
    with pytest.raises(AssertionError, match="the step started"):
        main(["push-winner", *map(str, push)])
    with pytest.raises(AssertionError, match="the step started"):
        dry = (*push, "--pause-word-limit", 1000000, "--hub-dir", tmp_path / "hub")
        main(["push-winner", *map(str, dry)])


def test_the_heritage_switch_is_spelled_out_in_the_run_name_only_when_on():
    name = f"{COHERE}--casablanca-on--noise-off--epochs-4"
    assert run_name(COHERE, "on", "off", 4, None, "off", "off") == name
    assert run_name(COHERE, "on", "off", 4, None, "off", "on") == (
        f"{name}--heritage-on"
    )
    assert run_name(COHERE, "on", "off", 4, None, "on", "on") == (
        f"{name}--pauses-on--heritage-on"
    )
    assert run_name(COHERE, "on", "off", 4, 5e-6, "on", "on") == (
        f"{name}--pauses-on--heritage-on--lr-5e-06"
    )


def test_heritage_on_needs_the_prepared_stores(tmp_path):
    arguments = ("--base", COHERE, "--store", tmp_path, "--run-dir", tmp_path / "run")
    with pytest.raises(SystemExit, match="--heritage on needs the prepared stores"):
        main(["train", *map(str, arguments), "--heritage", "on"])


@pytest.mark.parametrize("rate", ["0", "-1e-5", "1", "nan", "inf", "fast"])
def test_a_learning_rate_that_cannot_train_is_refused(rate, tmp_path, capsys):
    arguments = ("--base", COHERE, "--stores", tmp_path, "--drive-dir", tmp_path)
    with pytest.raises(SystemExit) as stopped:
        main(["train", *map(str, arguments), f"--learning-rate={rate}"])
    assert stopped.value.code == 2
    assert "is not a learning rate" in capsys.readouterr().err
    assert not (tmp_path / stages.RUNS).exists()


def test_a_run_with_its_own_learning_rate_gets_its_own_folder_and_push(
    tiny_models, tmp_path
):
    stores, drive, hub_dir = tmp_path / "stores", tmp_path / "drive", tmp_path / "hub"
    stages.run_prepare(stores_dir=stores, sample=True)
    run = ("--base", COHERE, "--stores", stores, "--drive-dir", drive, "--epochs", 1)
    train = (*run, "--tiny-dir", tiny_models[COHERE].parent, "--batch-size", 4)
    train += ("--evals-per-epoch", 1, "--dev-max-new-tokens", 8)
    # Tiny random models write noise, so the pause gate is left wide open.
    train += ("--pause-word-limit", 1000000)
    push = (*run, "--work-dir", tmp_path / "work", "--hub-dir", hub_dir)

    assert main(["train", *map(str, train)]) == 0
    usual = drive / stages.RUNS / run_name(COHERE, "on", "off", 1)
    before = {
        path.name: path.read_bytes() for path in usual.iterdir() if path.is_file()
    }
    assert stages.RUN in before and stages.BEST in before

    assert main(["train", *map(str, train), "--learning-rate", "5e-4"]) == 0
    other = drive / stages.RUNS / f"{usual.name}--lr-0.0005"
    record = json.loads((other / stages.RUN).read_text(encoding="utf-8"))
    assert record["finished"] is True
    assert record["settings"]["learning_rate"] == 5e-4
    # The run at the usual rate was not touched by the second run.
    after = {path.name: path.read_bytes() for path in usual.iterdir() if path.is_file()}
    assert after == before
    kept = json.loads(before[stages.RUN])["settings"]["learning_rate"]
    assert kept == BASES[COHERE].learning_rate

    # The push needs the same rate to find the run, and names the push after it.
    arguments = ["push-scratch", "--best", *map(str, push), "--learning-rate", "5e-4"]
    assert main(arguments) == 0
    pushed = hub_dir / SCRATCH_REPO / stages.RUNS
    assert (pushed / other.name / "config.json").is_file()
    assert not (pushed / usual.name).exists()

    # A run with pauses on gets its own folder too, and its push finds it.
    assert main(["train", *map(str, train), "--pauses", "on"]) == 0
    paused = drive / stages.RUNS / f"{usual.name}--pauses-on"
    record = json.loads((paused / stages.RUN).read_text(encoding="utf-8"))
    assert record["finished"] is True and record["pauses"] is True
    assert record["settings"]["pauses"] is True
    assert record["pause_word_limit"] == 1000000
    after = {path.name: path.read_bytes() for path in usual.iterdir() if path.is_file()}
    assert after == before
    assert json.loads(before[stages.RUN])["pauses"] is False
    assert main(["push-scratch", "--best", *map(str, push), "--pauses", "on"]) == 0
    assert (pushed / paused.name / "config.json").is_file()
    assert not (pushed / usual.name).exists()

    # A run with heritage on gets its own folder too, and its push finds it.
    assert main(["train", *map(str, train), "--heritage", "on"]) == 0
    with_heritage = drive / stages.RUNS / f"{usual.name}--heritage-on"
    record = json.loads((with_heritage / stages.RUN).read_text(encoding="utf-8"))
    assert record["finished"] is True and record["heritage_on"] is True
    assert record["settings"]["sources"][-1] == "heritage_train"
    assert record["train_clips"] == json.loads(before[stages.RUN])["train_clips"] + 12
    assert json.loads(before[stages.RUN])["heritage_on"] is False
    after = {path.name: path.read_bytes() for path in usual.iterdir() if path.is_file()}
    assert after == before
    assert main(["push-scratch", "--best", *map(str, push), "--heritage", "on"]) == 0
    assert (pushed / with_heritage.name / "config.json").is_file()

    # The selection of a dry run takes the same open limit, and says so.
    select = ["select", "--drive-dir", str(drive)]
    assert main(select) == 0
    assert json.loads((drive / stages.SELECTION).read_text())["pause_word_limit"] == 3
    assert main([*select, "--pause-word-limit", "1000000"]) == 0
    chosen = json.loads((drive / stages.SELECTION).read_text())
    assert chosen["pause_word_limit"] == 1000000 and chosen["winner"] is not None
