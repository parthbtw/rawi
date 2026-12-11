"""Runs the scoring notebook from top to bottom as a dry run.

The dry run voices three heritage test clips with the fake voice and scores
them with the fake model. Everything else is the code Colab runs.
"""

import json
from pathlib import Path

import nbformat
import pytest
from nbclient import NotebookClient

from rawi_heritage import LABEL

NOTEBOOK = Path(__file__).resolve().parents[1] / "notebooks" / "score.ipynb"
SECRETS = ("HF_TOKEN",)
TEST_SET = "Heritage test (synthetic speech, not checked by a native speaker)"
REVISION = "0123456789abcdef0123456789abcdef01234567"


def _text(notebook) -> str:
    """Everything the executed notebook printed or displayed."""
    parts = []
    for cell in notebook.cells:
        for output in cell.get("outputs", []):
            parts.append(output.get("text", ""))
            parts.extend(str(value) for value in output.get("data", {}).values())
    return "\n".join(parts)


def _execute(tmp_path, monkeypatch, checkpoint=""):
    monkeypatch.setenv("RAWI_BAKEOFF_DRY_RUN", "1")
    monkeypatch.setenv("RAWI_BAKEOFF_RESULTS_DIR", str(tmp_path / "results"))
    monkeypatch.setenv("RAWI_SCORE_DRY_RUN_CHECKPOINT", checkpoint)
    for name in SECRETS:
        monkeypatch.setenv(name, f"sentinel-value-of-{name}")
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    client = NotebookClient(
        notebook,
        timeout=180,
        kernel_name="python3",
        resources={"metadata": {"path": str(NOTEBOOK.parent)}},
    )
    client.execute()
    return _text(notebook), tmp_path / "results"


def test_score_notebook_scores_a_model_on_the_heritage_test_set(tmp_path, monkeypatch):
    output, results = _execute(tmp_path, monkeypatch)

    assert "HF_TOKEN: set" in output
    assert "sentinel-value-of" not in output
    assert "Scoring the model fake" in output

    # Three clips were voiced, transcribed and scored.
    folder = results / "heritage_test" / "fake"
    lines = (folder / "transcripts.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 3
    first = json.loads(lines[0])
    assert first["clip_id"] == "ht-001__ar-AE-FatimaNeural"
    assert first["source_id"] == "ht-001"
    scores = json.loads((folder / "scores.v2.json").read_text(encoding="utf-8"))
    assert scores["metric_version"] == 2
    assert scores["dataset_label"] == TEST_SET
    assert scores["heritage"]["scope"] == "distinctive"
    # Every heritage sentence holds a distinctive term, and the fake model
    # writes nothing for these clips.
    assert scores["heritage"]["total"] >= 3
    assert scores["heritage"]["matched"] == 0

    # The table names its metric version, reports matched of total, and
    # carries the label of the synthetic set.
    assert "Metric version 2." in output
    row = f"| Fake model (dry run) | {TEST_SET} | 100.0 | 100.0 | 0 of "
    assert row in output
    assert LABEL in output
    table = (results / "benchmark_results.v2.md").read_text(encoding="utf-8")
    assert row in table
    assert not (results / "benchmark_results.md").exists()

    # The last cell lists clips that are safe to offer as samples in the app.
    assert f"== Fake model (dry run) on {TEST_SET} ==" in output
    assert "No clip had every distinctive term written right." in output


def test_score_notebook_scores_a_checkpoint_under_its_own_key(tmp_path, monkeypatch):
    output, results = _execute(tmp_path, monkeypatch, checkpoint="parthbtw/rawi-asr")
    assert f"Scoring the checkpoint parthbtw/rawi-asr at {REVISION}" in output
    folder = results / "heritage_test" / "ft--parthbtw--rawi-asr--0123456789ab"
    identity = json.loads((folder / "run.json").read_text(encoding="utf-8"))
    assert (identity["model_id"], identity["revision"]) == (
        "parthbtw/rawi-asr",
        REVISION,
    )
    assert f"| Rawi fine-tuned (revision 0123456789ab) | {TEST_SET} |" in output
    assert not (results / "heritage_test" / "fake").exists()


def test_score_notebook_is_committed_without_outputs():
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type == "code":
            assert cell.outputs == []
            assert cell.execution_count is None


def test_score_notebook_reads_only_the_agreed_secret_names():
    source = "\n".join(
        cell.source for cell in nbformat.read(NOTEBOOK, as_version=4).cells
    )
    assert f"SECRET_NAMES = {list(SECRETS)!r}".replace("'", '"') in source


@pytest.mark.parametrize("phrase", ["Synthetic", "not been checked by a native"])
def test_score_notebook_labels_the_heritage_set(phrase):
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    text = "\n".join(cell.source for cell in notebook.cells).lower()
    assert phrase.lower() in text
