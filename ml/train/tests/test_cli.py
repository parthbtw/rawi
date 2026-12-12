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
