"""Runs the scoring notebook from top to bottom as a dry run.

The dry run voices three heritage test clips with the fake voice and scores
them with the fake model. Everything else is the code Colab runs.
"""

import json
from pathlib import Path

import nbformat
import pytest
from nbclient import NotebookClient
from nbclient.exceptions import CellExecutionError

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


def _execute(tmp_path, monkeypatch, checkpoint="", final=False, revision=None):
    monkeypatch.setenv("RAWI_BAKEOFF_DRY_RUN", "1")
    monkeypatch.setenv("RAWI_BAKEOFF_RESULTS_DIR", str(tmp_path / "results"))
    monkeypatch.setenv("RAWI_SCORE_DRY_RUN_CHECKPOINT", checkpoint)
    if revision is None:
        monkeypatch.delenv("RAWI_SCORE_DRY_RUN_REVISION", raising=False)
    else:
        monkeypatch.setenv("RAWI_SCORE_DRY_RUN_REVISION", revision)
    monkeypatch.setenv("RAWI_SCORE_DRY_RUN_FINAL", "1" if final else "")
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
    scores = json.loads((folder / "scores.v3.json").read_text(encoding="utf-8"))
    assert scores["metric_version"] == 3
    assert scores["dataset_label"] == TEST_SET
    assert scores["heritage"]["scope"] == "distinctive"
    # Every heritage sentence holds a distinctive term, and the fake model
    # writes nothing for these clips.
    assert scores["heritage"]["total"] >= 3
    assert scores["heritage"]["matched"] == 0

    # The table names its metric version, reports matched of total, and
    # carries the label of the synthetic set.
    assert "Metric version 3." in output
    row = f"| Fake model (dry run) | {TEST_SET} | 100.0 | 100.0 | 100.0 | 0 of "
    assert row in output
    assert LABEL in output
    table = (results / "benchmark_results.v3.md").read_text(encoding="utf-8")
    assert row in table
    assert not (results / "benchmark_results.md").exists()

    # The term hits cell lists clips that are safe to offer as samples in the app.
    assert f"== Fake model (dry run) on {TEST_SET} ==" in output
    assert "No clip had every distinctive term written right." in output

    # The final test scoring is off, so only the heritage test set was scored.
    assert "The final test scoring is switched off." in output
    assert sorted(path.name for path in results.iterdir() if path.is_dir()) == [
        "heritage_test"
    ]


def test_score_notebook_scores_a_checkpoint_under_its_own_key(tmp_path, monkeypatch):
    output, results = _execute(tmp_path, monkeypatch, checkpoint="parthbtw/rawi-asr")
    assert f"Scoring the checkpoint parthbtw/rawi-asr at {REVISION}" in output
    folder = results / "heritage_test" / "ft--parthbtw--rawi-asr--0123456789ab--dry-run"
    identity = json.loads((folder / "run.json").read_text(encoding="utf-8"))
    assert (identity["model_id"], identity["revision"]) == (
        "parthbtw/rawi-asr",
        REVISION,
    )
    assert (
        f"| Rawi fine-tuned (revision 0123456789ab, dry run) | {TEST_SET} |" in output
    )
    assert not (results / "heritage_test" / "fake").exists()
    # Naming a checkpoint does not start the final test scoring.
    assert "The final test scoring is switched off." in output
    assert "Final test scoring of" not in output
    assert [path.name for path in results.iterdir() if path.is_dir()] == [
        "heritage_test"
    ]


def test_score_notebook_runs_the_final_test_scoring_only_when_switched_on(
    tmp_path, monkeypatch
):
    output, results = _execute(
        tmp_path, monkeypatch, checkpoint="parthbtw/rawi-asr", final=True
    )
    assert f"Final test scoring of parthbtw/rawi-asr at {REVISION}" in output
    assert "The final test scoring is switched off." not in output
    # The dry run stands in the built-in sample for the two test splits.
    folder = results / "sample" / "ft--parthbtw--rawi-asr--0123456789ab--dry-run"
    lines = (folder / "transcripts.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 6
    label = "Rawi fine-tuned (revision 0123456789ab, dry run)"
    assert f"| {label} | Built-in sample (dry run) |" in output


def test_score_notebook_final_test_scoring_needs_a_checkpoint(tmp_path, monkeypatch):
    with pytest.raises(CellExecutionError, match="frozen fine-tuned checkpoint"):
        _execute(tmp_path, monkeypatch, final=True)
    assert not (tmp_path / "results" / "sample").exists()


@pytest.mark.parametrize(
    ("checkpoint", "revision", "named"),
    [
        ("parthbtw/rawi-asr", "", "Empty in this cell: CHECKPOINT_REVISION."),
        ("parthbtw/rawi-asr", "  ", "Empty in this cell: CHECKPOINT_REVISION."),
        # A commit id without a repo must not score version 0 by mistake.
        ("", REVISION, "Empty in this cell: CHECKPOINT_REPO."),
    ],
)
def test_score_notebook_names_the_checkpoint_line_left_empty(
    tmp_path, monkeypatch, checkpoint, revision, named
):
    with pytest.raises(CellExecutionError) as stopped:
        _execute(tmp_path, monkeypatch, checkpoint=checkpoint, revision=revision)
    assert named in str(stopped.value)
    # It stops in the cell that names the model, before anything is scored.
    assert not list((tmp_path / "results").rglob("transcripts.jsonl"))
    assert not list((tmp_path / "results").rglob("run.json"))


def test_score_notebook_keeps_the_final_test_scoring_apart_and_off():
    cells = nbformat.read(NOTEBOOK, as_version=4).cells
    code = [cell.source for cell in cells if cell.cell_type == "code"]
    # The switch is in the last code cell only, and it is off as committed.
    assert [index for index, text in enumerate(code) if "--final-test-scoring" in text]
    assert all("--final-test-scoring" not in text for text in code[:-1])
    assert code[-1].count("FINAL_TEST_SCORING = False") == 1
    assert 'FINAL_DATASETS = "mixat_test,casablanca_uae_test"' in code[-1]
    # The ordinary run names the heritage test set and no public test split.
    ordinary = "\n".join(code[:-1])
    assert 'DATASETS = "heritage_test"' in ordinary
    assert "mixat_test" not in ordinary and "casablanca_uae_test" not in ordinary
    # Its section says when it may run.
    section = cells[-2]
    assert section.cell_type == "markdown"
    assert section.source.startswith("The one final test scoring")
    assert "switched off" in section.source
    assert "It runs once" in section.source
    assert "confirmed that the fine-tuned winner is frozen" in section.source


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
