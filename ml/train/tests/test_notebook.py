"""Runs the Colab notebook from top to bottom as a dry run.

The dry run swaps the real base models for tiny random ones, the Mixat clips
for made up ones and the Hub for a local folder. Everything else is the code
Colab runs: the same cells launch the same scripts.
"""

from __future__ import annotations

import ast
import json
from pathlib import Path

import nbformat
import pytest
from nbclient import NotebookClient

from rawi_train import stages
from rawi_train.cli import run_name
from rawi_train.config import BASES, SCRATCH_REPO, WINNER_REPO
from rawi_train.early_check import REPORT, REPORT_END, REPORT_START

NOTEBOOK = Path(__file__).resolve().parents[2] / "notebooks" / "train.ipynb"
SECRETS = ("HF_TOKEN", "HF_TOKEN_SCRATCH")
WINNER_SECRET = "HF_TOKEN_WINNER"


def _text(notebook) -> str:
    parts = []
    for cell in notebook.cells:
        for output in cell.get("outputs", []):
            parts.append(output.get("text", ""))
            parts.extend(str(value) for value in output.get("data", {}).values())
    return "\n".join(parts)


@pytest.fixture(scope="module")
def executed(tiny_models, tmp_path_factory):
    root = tmp_path_factory.mktemp("notebook")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("RAWI_TRAIN_DRY_RUN", "1")
        patch.setenv("RAWI_TRAIN_DRY_RUN_DIR", str(root))
        for name in (*SECRETS, WINNER_SECRET):
            patch.setenv(name, f"sentinel-value-of-{name}")
        notebook = nbformat.read(NOTEBOOK, as_version=4)
        client = NotebookClient(
            notebook,
            timeout=900,
            kernel_name="python3",
            resources={"metadata": {"path": str(NOTEBOOK.parent)}},
        )
        client.execute()
    return notebook, root


def test_notebook_runs_the_early_check_from_top_to_bottom(executed):
    notebook, root = executed
    output = _text(notebook)

    # The secrets cell reports each token without ever showing its value.
    for name in SECRETS:
        assert f"{name}: set" in output
    assert "sentinel-value-of" not in output
    for path in root.rglob("*.json*"):
        assert "sentinel-value-of" not in path.read_text(errors="ignore"), path

    assert "The scratch token works." in output
    for base in BASES.values():
        assert f"- {base.label}: ok." in output
    assert "FAILED" not in output

    # The block Parth copies back is complete and is also saved to Drive.
    shown = json.loads(output.split(REPORT_START)[1].split(REPORT_END)[0])
    saved = json.loads((root / "drive" / "early-check" / REPORT).read_text())
    assert shown == saved
    assert [entry["status"] for entry in saved["bases"].values()] == ["ok", "ok"]
    assert (root / "hub" / SCRATCH_REPO / "early-check").is_dir()


def test_notebook_runs_the_full_pipeline_after_the_early_check(executed):
    notebook, root = executed
    output = _text(notebook)
    drive, hub_dir = root / "drive", root / "hub"

    # My data: both sources were prepared, with dev clips held out.
    assert "Preparing Mixat train" in output
    assert "6 dev clips" in output and "4 dev clips" in output

    # My training runs: every run in the cell finished with pauses on and
    # went to the scratch repo.
    cohere = "cohere-transcribe-2"
    names = [
        run_name(cohere, "on", "off", 4, None, "on"),
        run_name(cohere, "on", "off", 4, None, "on", "on"),
        run_name(cohere, "on", "off", 8, None, "on"),
        run_name(cohere, "on", "off", 4, 5e-6, "on"),
        run_name(cohere, "on", "on", 4, None, "on"),
    ]
    assert sorted(names) == sorted(
        folder.name for folder in (drive / stages.RUNS).iterdir()
    )
    for name in names:
        record = json.loads((drive / stages.RUNS / name / stages.RUN).read_text())
        assert record["finished"] is True and record["pauses"] is True
        assert record["heritage_on"] is ("heritage-on" in name)
        assert record["train_clips"] == (36 if "heritage-on" in name else 24)
        assert record["settings"]["epochs"] == (8 if "epochs-8" in name else 4)
        assert f"Run {name} finished." in output
        assert (hub_dir / SCRATCH_REPO / stages.RUNS / name / "config.json").is_file()
    assert "pause check at step 0" in output
    # Every run reports the heritage dev slice, built from made up audio here.
    assert "Preparing Heritage training set (synthetic)" in output
    assert "18 clips: 12 train clips" in output
    assert output.count("heritage dev at step 0: ") == len(names)

    # My selection: dev scores only, and a winner by the rule.
    assert "Dev scores only, from the held out dev slices." in output
    assert "Winner by the rule:" in output
    assert "DRY RUN: the word limit of the pause gate is 1000000" in output
    chosen = json.loads((drive / stages.SELECTION).read_text())
    assert chosen["winner"]["gate"]["passed"] is True
    assert "Heritage dev" in output
    trained = "yes" if chosen["winner"]["trained_on_heritage"] else "no"

    # My winner: pushed to the root of the winner repo, revision printed in full.
    assert f"{WINNER_SECRET}: set" in output
    block = output.split(stages.WINNER_START)[1].split(stages.WINNER_END)[0]
    printed = dict(line.split(": ", 1) for line in block.strip().splitlines())
    saved = json.loads((drive / stages.WINNER).read_text())
    assert printed["repo"] == saved["repo"] == WINNER_REPO
    assert printed["revision"] == saved["revision"]
    assert len(printed["revision"]) == 40
    assert printed["kind"] == saved["kind"] == chosen["winner"]["kind"]
    assert printed["trained on synthetic heritage clips"] == trained
    assert saved["run"] == chosen["winner"]["run"]
    assert (hub_dir / WINNER_REPO / "model.safetensors").is_file()
    assert f"--checkpoint-revision {saved['revision']}" in output
    assert "Nothing was pushed" not in output


def test_the_committed_notebook_does_not_push_a_winner_until_told_to():
    cells = [
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code" and "push-winner" in cell.source
    ]
    assert len(cells) == 1
    assert "PUSH_WINNER = False" in cells[0]
    assert "if PUSH_WINNER or DRY_RUN:" in cells[0]


def _launches_of_the_runs_cell(runs):
    """Run the cell under "My training runs" with `runs` and a recording launch."""
    cells = [
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code" and "RUNS = [" in cell.source
    ]
    assert len(cells) == 1
    tree = ast.parse(cells[0])
    assigned = [
        node
        for node in tree.body
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "RUNS"
    ]
    assert len(assigned) == 1
    assigned[0].value = ast.parse(repr(runs), mode="eval").body
    launches = []
    names = ("STORES_DIR", "SAVE_DIR", "WORK_DIR", "TRAIN_ARGUMENTS", "HUB_ARGUMENTS")
    scope = {name: () if name.endswith("ARGUMENTS") else name for name in names}
    scope["launch"] = lambda *arguments: launches.append(arguments)
    exec(compile(ast.fix_missing_locations(tree), "runs cell", "exec"), scope)
    return launches


def _run_folder(arguments):
    switches = dict(zip(arguments[1::2], arguments[2::2], strict=False))
    return run_name(
        switches["--base"],
        switches["--casablanca"],
        switches["--noise"],
        switches["--epochs"],
        switches.get("--learning-rate"),
        switches.get("--pauses", "off"),
        switches.get("--heritage", "off"),
    )


def test_the_runs_cell_gives_a_learning_rate_to_the_training_and_to_its_push():
    usual = {"base": "cohere-transcribe-2", "casablanca": "on", "noise": "off"}
    usual["epochs"] = 4
    launches = _launches_of_the_runs_cell([usual, {**usual, "learning_rate": 5e-6}])
    assert [arguments[0] for arguments in launches] == ["train", "push-scratch"] * 2
    plain, plain_push, slow, slow_push = launches
    assert "--learning-rate" not in plain and "--learning-rate" not in plain_push
    for arguments in (slow, slow_push):
        assert arguments[arguments.index("--learning-rate") + 1] == 5e-6
    # The training and its push name the same folder, and each run has its own.
    name = "cohere-transcribe-2--casablanca-on--noise-off--epochs-4"
    assert _run_folder(plain) == _run_folder(plain_push[1:]) == name
    assert _run_folder(slow) == _run_folder(slow_push[1:]) == f"{name}--lr-5e-06"


def test_the_runs_cell_gives_the_pauses_switch_to_the_training_and_to_its_push():
    usual = {"base": "cohere-transcribe-2", "casablanca": "on", "noise": "off"}
    usual["epochs"] = 4
    runs = [usual, {**usual, "pauses": "on"}, {**usual, "pauses": "on"}]
    runs[2]["learning_rate"] = 5e-6
    launches = _launches_of_the_runs_cell(runs)
    assert [arguments[0] for arguments in launches] == ["train", "push-scratch"] * 3
    plain, plain_push, paused, paused_push, slow, slow_push = launches
    assert "--pauses" not in plain and "--pauses" not in plain_push
    for arguments in (paused, paused_push, slow, slow_push):
        assert arguments[arguments.index("--pauses") + 1] == "on"
    name = "cohere-transcribe-2--casablanca-on--noise-off--epochs-4"
    assert _run_folder(plain) == _run_folder(plain_push[1:]) == name
    assert _run_folder(paused) == _run_folder(paused_push[1:]) == f"{name}--pauses-on"
    assert (
        _run_folder(slow)
        == _run_folder(slow_push[1:])
        == (f"{name}--pauses-on--lr-5e-06")
    )


def test_the_runs_cell_gives_the_heritage_switch_to_the_training_and_to_its_push():
    usual = {"base": "cohere-transcribe-2", "casablanca": "on", "noise": "off"}
    usual.update(epochs=4, pauses="on")
    launches = _launches_of_the_runs_cell([usual, {**usual, "heritage": "on"}])
    plain, plain_push, with_heritage, with_heritage_push = launches
    assert "--heritage" not in plain and "--heritage" not in plain_push
    for arguments in (with_heritage, with_heritage_push):
        assert arguments[arguments.index("--heritage") + 1] == "on"
    name = "cohere-transcribe-2--casablanca-on--noise-off--epochs-4--pauses-on"
    assert _run_folder(plain) == _run_folder(plain_push[1:]) == name
    assert (
        _run_folder(with_heritage)
        == _run_folder(with_heritage_push[1:])
        == f"{name}--heritage-on"
    )


def test_the_notebook_reads_the_heritage_training_folder_and_never_the_test_one():
    source = "\n".join(
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code"
    )
    assert 'HERITAGE_DIR = "/content/drive/MyDrive/rawi/heritage/train"' in source
    assert source.count("--heritage-dir") == 1
    assert 'PREPARE_ARGUMENTS = ("--heritage-dir", HERITAGE_DIR)' in source
    assert "heritage/test" not in source


def test_the_runs_in_the_committed_notebook_all_train_with_pauses_on():
    """The runs Parth starts from the notebook as it is committed."""
    cells = [
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code" and "RUNS = [" in cell.source
    ]
    scope = {"launch": lambda *arguments: None}
    names = ("STORES_DIR", "SAVE_DIR", "WORK_DIR", "TRAIN_ARGUMENTS", "HUB_ARGUMENTS")
    scope.update({name: () for name in names})
    exec(compile(cells[0], "runs cell", "exec"), scope)
    runs = scope["RUNS"]
    assert len(runs) == 5
    assert all(run["pauses"] == "on" for run in runs)
    assert all(run["base"] == "cohere-transcribe-2" for run in runs)
    settings = [
        (run["casablanca"], run["noise"], run["epochs"], run.get("learning_rate"))
        for run in runs
    ]
    assert settings == [
        ("on", "off", 4, None),
        ("on", "off", 4, None),
        ("on", "off", 8, None),
        ("on", "off", 4, 5e-6),
        ("on", "on", 4, None),
    ]
    # The second run is the first one with the heritage clips added, so the
    # two can be compared. No other run trains on heritage clips.
    assert [run.get("heritage", "off") for run in runs] == [
        "off",
        "on",
        "off",
        "off",
        "off",
    ]


def test_a_real_run_of_the_notebook_never_opens_the_pause_gate():
    """Only the dry run branch passes another word limit to the scripts."""
    source = "\n".join(
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code"
    )
    assert source.count("--pause-word-limit") == 1
    before, after = source.split("--pause-word-limit")
    assert before.rfind("if DRY_RUN:") > before.rfind("\nDRY_RUN_ARGUMENTS")
    assert after.index("elif IN_COLAB:") > 0
    assert "SELECT_ARGUMENTS = WINNER_ARGUMENTS = ()" in source


def test_notebook_is_committed_without_outputs():
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type == "code":
            assert cell.outputs == []
            assert cell.execution_count is None


def test_notebook_reads_only_the_agreed_secret_names():
    source = "\n".join(
        cell.source for cell in nbformat.read(NOTEBOOK, as_version=4).cells
    )
    assert f"SECRET_NAMES = {list(SECRETS)!r}".replace("'", '"') in source
    # The winner token is read in one cell, for one script. No early check
    # or trial run ever has it in its environment.
    cells = [
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code" and WINNER_SECRET in cell.source
    ]
    assert len(cells) == 1
    assert cells[0].count("launch(") == 1 and '"push-winner"' in cells[0]
    assert f'os.environ["{WINNER_SECRET}"]' not in cells[0]


def test_notebook_only_launches_scripts():
    """Training runs as scripts. No cell imports the training libraries."""
    for cell in nbformat.read(NOTEBOOK, as_version=4).cells:
        if cell.cell_type != "code":
            continue
        for library in ("import torch", "import transformers", "import datasets"):
            assert library not in cell.source
