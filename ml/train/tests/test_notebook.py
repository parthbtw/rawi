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

from rawi_train.config import BASES, SCRATCH_REPO
from rawi_train.early_check import REPORT, REPORT_END, REPORT_START

NOTEBOOK = Path(__file__).resolve().parents[2] / "notebooks" / "train.ipynb"
SECRETS = ("HF_TOKEN", "HF_TOKEN_SCRATCH")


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
        for name in SECRETS:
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
    # The winner token is not needed for an early check or a trial run.
    code = "\n".join(
        cell.source
        for cell in nbformat.read(NOTEBOOK, as_version=4).cells
        if cell.cell_type == "code"
    )
    assert "HF_TOKEN_WINNER" not in code


def test_notebook_only_launches_scripts():
    """Training runs as scripts. No cell imports the training libraries."""
    for cell in nbformat.read(NOTEBOOK, as_version=4).cells:
        if cell.cell_type != "code":
            continue
        for library in ("import torch", "import transformers", "import datasets"):
            assert library not in cell.source
