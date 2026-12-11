"""The whole early check, end to end, on tiny models and a stand-in Hub."""

from __future__ import annotations

import json

import pytest
from safetensors.torch import load_file

from rawi_train import early_check
from rawi_train.cli import main
from rawi_train.config import BASES, SCRATCH_REPO, WINNER_REPO
from rawi_train.hub import SERVING_DTYPES


@pytest.fixture(scope="module")
def checked(tiny_models, tmp_path_factory):
    root = tmp_path_factory.mktemp("early-check")
    code = main(
        [
            "early-check",
            *("--work-dir", str(root / "work")),
            *("--drive-dir", str(root / "drive")),
            *("--hub-dir", str(root / "hub")),
            "--dry-run",
        ]
    )
    report_path = root / "drive" / "early-check" / early_check.REPORT
    return code, json.loads(report_path.read_text(encoding="utf-8")), root


def test_the_early_check_passes_for_both_bases(checked):
    code, report, _ = checked
    assert code == 0
    assert list(report["bases"]) == list(BASES)
    for key, entry in report["bases"].items():
        assert entry["status"] == "ok", entry
        assert entry["model_id"] == BASES[key].model_id
        assert entry["all_weights_trained"] is True


def test_each_base_was_updated_saved_resumed_and_updated_again(checked):
    _, report, root = checked
    for key, entry in report["bases"].items():
        assert entry["resumed_from_step"] == 1
        assert entry["loss_first_update"] > 0
        assert entry["loss_second_update"] > 0
        assert entry["checkpoint_gb"] > 0
        # The checkpoint is removed once it has been pushed, to free Drive.
        run = root / "drive" / "early-check" / key
        assert (run / "train_log.jsonl").is_file()
        assert not (run / "checkpoints").exists()


def test_each_base_was_pushed_to_the_scratch_repo_and_nowhere_else(checked):
    _, report, root = checked
    assert sorted(path.name for path in (root / "hub").iterdir()) == ["parthbtw"]
    assert not (root / "hub" / WINNER_REPO).exists()
    for key, entry in report["bases"].items():
        pushed = entry["pushed"]
        assert pushed["repo"] == SCRATCH_REPO
        assert pushed["path"] == f"early-check/{key}"
        assert pushed["step"] == 2
        folder = root / "hub" / SCRATCH_REPO / "early-check" / key
        weights = load_file(str(folder / "model.safetensors"))
        floats = {t.dtype for t in weights.values() if t.is_floating_point()}
        assert floats == {SERVING_DTYPES[BASES[key].kind]}
        assert (folder / "config.json").is_file()


def test_the_report_has_what_is_needed_to_plan_the_full_run(checked):
    _, report, _ = checked
    assert report["dry_run"] is True
    assert report["clips"] == 8
    assert report["drive_free_gb"] > 0
    assert set(report["libraries"]) >= {"torch", "transformers", "datasets"}
    for entry in report["bases"].values():
        measure = entry["measure"]
        assert measure["seconds_per_step"] > 0
        assert measure["worst_case_seconds_per_step"] > 0
        assert measure["worst_case_clip_seconds"] == 29.5
        assert entry["estimated_minutes_per_epoch"] > 0


def test_a_base_that_fails_is_reported_and_the_other_still_runs(
    tiny_models, tmp_path, monkeypatch, capsys
):
    real_stage = early_check._stage

    def stage(arguments, result_path):
        if "cohere-transcribe-2" in map(str, arguments):
            raise early_check.StageError("The step `train` stopped with an error.")
        return real_stage(arguments, result_path)

    monkeypatch.setattr(early_check, "_stage", stage)
    code = early_check.run_early_check(
        base_keys=list(BASES),
        work_dir=tmp_path / "work",
        drive_dir=tmp_path / "drive",
        dry_run=True,
        hub_dir=tmp_path / "hub",
    )
    assert code == 1
    printed = capsys.readouterr().out
    assert "Cohere Transcribe 2.0: FAILED" in printed
    assert "Whisper large-v3: ok" in printed
    assert early_check.REPORT_START in printed and early_check.REPORT_END in printed
    report = json.loads(printed.split(early_check.REPORT_START)[1].split("=====")[0])
    assert report["bases"]["cohere-transcribe-2"]["status"] == "failed"
    assert report["bases"]["whisper-large-v3"]["status"] == "ok"


def test_a_second_process_that_did_not_resume_fails_the_base(
    tiny_models, tmp_path, monkeypatch, capsys
):
    real_stage = early_check._stage

    def stage(arguments, result_path):
        result = real_stage(arguments, result_path)
        if "--measure" in map(str, arguments):
            # As if the second process had started again from the base model.
            result["resumed_from"] = None
        return result

    monkeypatch.setattr(early_check, "_stage", stage)
    code = early_check.run_early_check(
        base_keys=["whisper-large-v3"],
        work_dir=tmp_path / "work",
        drive_dir=tmp_path / "drive",
        dry_run=True,
        hub_dir=tmp_path / "hub",
    )
    assert code == 1
    printed = capsys.readouterr().out
    assert "Whisper large-v3: FAILED" in printed
    assert "did not resume from the checkpoint" in printed
    # Nothing of a base that failed this check is pushed.
    assert (
        not (tmp_path / "hub" / "parthbtw")
        .joinpath("rawi-emirati-asr-scratch", "early-check", "whisper-large-v3")
        .exists()
    )


def test_a_token_that_reaches_the_winner_repo_stops_the_check_at_once(
    tmp_path, monkeypatch
):
    class WideHub:
        def token_reach(self, repo):
            return "write"

    monkeypatch.setattr(early_check, "scratch_hub", lambda hub_dir: WideHub())
    with pytest.raises(Exception, match="can also write"):
        early_check.run_early_check(
            base_keys=list(BASES),
            work_dir=tmp_path / "work",
            drive_dir=tmp_path / "drive",
            dry_run=True,
        )
    assert not (tmp_path / "work" / "tiny").exists()


def test_checkpoints_more_than_30_minutes_apart_are_refused(tmp_path):
    arguments = ["train", "--base", "whisper-large-v3", "--store", str(tmp_path)]
    arguments += ["--run-dir", str(tmp_path), "--checkpoint-minutes", "31"]
    with pytest.raises(SystemExit, match="30 minutes"):
        main(arguments)
