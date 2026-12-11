"""Runs the Colab notebook from top to bottom as a dry run.

The dry run swaps the real base models for tiny random ones, the Mixat clips
for made up ones and the Hub for a local folder. Everything else is the code
Colab runs: the same cells launch the same scripts.
"""

from __future__ import annotations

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

    # My training runs: both bases finished and went to the scratch repo.
    for base in BASES:
        name = run_name(base, "on", "off", 4)
        record = json.loads((drive / stages.RUNS / name / stages.RUN).read_text())
        assert record["finished"] is True
        assert record["settings"]["epochs"] == 4
        assert f"Run {name} finished." in output
        assert (hub_dir / SCRATCH_REPO / stages.RUNS / name / "config.json").is_file()

    # My selection: dev scores only, and a winner by the rule.
    assert "Dev scores only, from the held out dev slices." in output
    assert "Winner by the rule:" in output
    chosen = json.loads((drive / stages.SELECTION).read_text())

    # My winner: pushed to the root of the winner repo, revision printed in full.
    assert f"{WINNER_SECRET}: set" in output
    block = output.split(stages.WINNER_START)[1].split(stages.WINNER_END)[0]
    printed = dict(line.split(": ", 1) for line in block.strip().splitlines())
    saved = json.loads((drive / stages.WINNER).read_text())
    assert printed["repo"] == saved["repo"] == WINNER_REPO
    assert printed["revision"] == saved["revision"]
    assert len(printed["revision"]) == 40
    assert printed["kind"] == saved["kind"] == chosen["winner"]["kind"]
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
