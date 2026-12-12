"""What the deploy workflow decides to deploy."""

from __future__ import annotations

import pytest

import deploy_plan
from deploy_plan import PlanProblem, plan

VERSION_0 = "CohereLabs/cohere-transcribe-2.0"
COMMIT = "e317dfd3fbb332e2478a9d8f6672a5a73731ce6b"
OTHER_COMMIT = "0123456789abcdef0123456789abcdef01234567"


def test_with_nothing_set_live_runs_the_stub():
    assert plan({}) == {
        "RAWI_ASR_APP_NAME": "rawi-asr",
        "RAWI_MODEL_ID": "stub",
        "RAWI_MODEL_REVISION": "",
        "RAWI_MODEL_FOLDER": "",
        "RAWI_ALLOWED_ORIGINS": "http://localhost:3000",
        "RAWI_LINE_TIMING": "",
    }


def test_live_takes_its_model_from_the_repository_variables():
    settings = plan(
        {
            "TARGET": "live",
            "VAR_MODEL_ID": VERSION_0,
            "VAR_MODEL_REVISION": COMMIT,
            "VAR_ALLOWED_ORIGINS": "https://rawi-captions.vercel.app,http://localhost:3000",
            "VAR_LINE_TIMING": "vad",
        }
    )
    assert settings == {
        "RAWI_ASR_APP_NAME": "rawi-asr",
        "RAWI_MODEL_ID": VERSION_0,
        "RAWI_MODEL_REVISION": COMMIT,
        "RAWI_MODEL_FOLDER": "",
        "RAWI_ALLOWED_ORIGINS": "https://rawi-captions.vercel.app,http://localhost:3000",
        "RAWI_LINE_TIMING": "vad",
    }


@pytest.mark.parametrize(
    "boxes",
    [
        {"INPUT_MODEL_ID": VERSION_0},
        {"INPUT_MODEL_REVISION": COMMIT},
        {"INPUT_MODEL_ID": "stub"},
        {"INPUT_MODEL_FOLDER": "runs/my-run"},
        {"INPUT_LINE_TIMING": "vad"},
    ],
)
def test_live_refuses_a_model_typed_in_at_run_time(boxes):
    with pytest.raises(PlanProblem, match="dev copy only"):
        plan({"TARGET": "live", "VAR_MODEL_ID": VERSION_0, **boxes})


def test_dev_deploys_to_its_own_app():
    assert plan({"TARGET": "dev"})["RAWI_ASR_APP_NAME"] == "rawi-asr-dev"


def test_dev_may_be_given_a_model_at_run_time():
    settings = plan(
        {
            "TARGET": "dev",
            "INPUT_MODEL_ID": VERSION_0,
            "INPUT_MODEL_REVISION": COMMIT,
            "VAR_MODEL_ID": "someone/else",
            "VAR_MODEL_REVISION": OTHER_COMMIT,
        }
    )
    assert settings["RAWI_MODEL_ID"] == VERSION_0
    assert settings["RAWI_MODEL_REVISION"] == COMMIT


def test_dev_may_be_given_a_folder_inside_the_model_repo():
    settings = plan(
        {
            "TARGET": "dev",
            "INPUT_MODEL_ID": "someone/scratch",
            "INPUT_MODEL_REVISION": COMMIT,
            "INPUT_MODEL_FOLDER": "/runs/cohere--epochs-4/",
        }
    )
    assert settings["RAWI_MODEL_FOLDER"] == "runs/cohere--epochs-4"
    # Without the box the model is read from the top level of the repo.
    assert plan({"TARGET": "dev"})["RAWI_MODEL_FOLDER"] == ""


@pytest.mark.parametrize(
    "folder",
    [
        "../other",
        "runs/../..",
        "runs//my-run",
        "runs/my run",
        "a/*",
        "x\nRAWI_MODEL_ID=y/z",
    ],
)
def test_a_folder_must_stay_inside_the_repo(folder):
    with pytest.raises(PlanProblem, match="not a folder inside a model repo"):
        plan(
            {
                "TARGET": "dev",
                "INPUT_MODEL_ID": VERSION_0,
                "INPUT_MODEL_REVISION": COMMIT,
                "INPUT_MODEL_FOLDER": folder,
            }
        )


def test_the_stub_drops_a_leftover_folder():
    settings = plan({"TARGET": "dev", "INPUT_MODEL_FOLDER": "runs/my-run"})
    assert settings["RAWI_MODEL_ID"] == "stub"
    assert settings["RAWI_MODEL_FOLDER"] == ""


def test_dev_may_try_a_line_timing_without_the_repository_variable():
    tried = plan(
        {"TARGET": "dev", "INPUT_LINE_TIMING": "vad", "VAR_LINE_TIMING": "words"}
    )
    assert tried["RAWI_LINE_TIMING"] == "vad"
    kept = plan({"TARGET": "dev", "VAR_LINE_TIMING": "vad"})
    assert kept["RAWI_LINE_TIMING"] == "vad"
    with pytest.raises(PlanProblem, match="line_timing box"):
        plan({"TARGET": "dev", "INPUT_LINE_TIMING": "fast"})


def test_dev_falls_back_to_the_repository_variables():
    settings = plan(
        {"TARGET": "dev", "VAR_MODEL_ID": VERSION_0, "VAR_MODEL_REVISION": COMMIT}
    )
    assert settings["RAWI_MODEL_ID"] == VERSION_0
    assert settings["RAWI_MODEL_REVISION"] == COMMIT


@pytest.mark.parametrize("revision", ["", "main", "v2", COMMIT[:7], COMMIT.upper()])
def test_a_real_model_needs_a_full_commit_id(revision):
    with pytest.raises(PlanProblem, match="full commit id"):
        plan({"VAR_MODEL_ID": VERSION_0, "VAR_MODEL_REVISION": revision})


def test_the_stub_drops_a_leftover_revision():
    settings = plan({"VAR_MODEL_ID": "stub", "VAR_MODEL_REVISION": COMMIT})
    assert settings["RAWI_MODEL_REVISION"] == ""


@pytest.mark.parametrize(
    "model_id",
    [
        "cohere-transcribe-2.0",
        "a/b/c",
        "owner/name; rm -rf /",
        "owner/na me",
        "$(id)/x",
    ],
)
def test_a_model_id_must_be_a_repo_id(model_id):
    with pytest.raises(PlanProblem, match="not a Hugging Face repo id"):
        plan({"VAR_MODEL_ID": model_id, "VAR_MODEL_REVISION": COMMIT})


def test_values_that_could_break_out_of_the_settings_file_are_refused():
    with pytest.raises(PlanProblem, match="RAWI_ALLOWED_ORIGINS"):
        plan({"VAR_ALLOWED_ORIGINS": "https://a.example\\nRAWI_MODEL_ID=x/y"})
    with pytest.raises(PlanProblem, match="RAWI_ALLOWED_ORIGINS"):
        plan({"VAR_ALLOWED_ORIGINS": "https://a.example\nRAWI_MODEL_ID=x/y"})
    with pytest.raises(PlanProblem, match="RAWI_LINE_TIMING"):
        plan({"VAR_LINE_TIMING": "fast"})
    with pytest.raises(PlanProblem, match="target"):
        plan({"TARGET": "production"})


def test_main_writes_the_settings_and_a_summary(tmp_path, capsys):
    env_file = tmp_path / "env"
    summary_file = tmp_path / "summary"
    status = deploy_plan.main(
        {
            "TARGET": "dev",
            "INPUT_MODEL_ID": VERSION_0,
            "INPUT_MODEL_REVISION": COMMIT,
            "INPUT_MODEL_FOLDER": "runs/my-run",
            "GITHUB_ENV": str(env_file),
            "GITHUB_STEP_SUMMARY": str(summary_file),
        }
    )
    assert status == 0
    assert env_file.read_text().splitlines() == [
        "RAWI_ASR_APP_NAME=rawi-asr-dev",
        f"RAWI_MODEL_ID={VERSION_0}",
        f"RAWI_MODEL_REVISION={COMMIT}",
        "RAWI_MODEL_FOLDER=runs/my-run",
        "RAWI_ALLOWED_ORIGINS=http://localhost:3000",
        "RAWI_LINE_TIMING=",
    ]
    summary = summary_file.read_text()
    assert "rawi-asr-dev" in summary
    assert VERSION_0 in summary
    assert COMMIT in summary
    assert "runs/my-run" in summary
    assert summary in capsys.readouterr().out


def test_main_reports_a_bad_plan_without_writing_settings(tmp_path, capsys):
    env_file = tmp_path / "env"
    status = deploy_plan.main({"VAR_MODEL_ID": VERSION_0, "GITHUB_ENV": str(env_file)})
    assert status == 1
    assert not env_file.exists()
    assert capsys.readouterr().out.startswith("::error::")
