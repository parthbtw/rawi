"""Runs the Colab notebook from top to bottom as a dry run.

The dry run swaps the real test sets for the built-in sample clips and the
real models for the fake one. Everything else is the code Colab runs: the
same cells launch the same scripts, which save, resume, score and report.
"""

import json
from pathlib import Path

import nbformat
import pytest
from nbclient import NotebookClient

NOTEBOOK = Path(__file__).resolve().parents[1] / "notebooks" / "bakeoff.ipynb"
SECRETS = ("HF_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "GITHUB_TOKEN")


def _text(notebook) -> str:
    """Everything the executed notebook printed or displayed."""
    parts = []
    for cell in notebook.cells:
        for output in cell.get("outputs", []):
            parts.append(output.get("text", ""))
            parts.extend(str(value) for value in output.get("data", {}).values())
    return "\n".join(parts)


@pytest.fixture
def executed(tmp_path, monkeypatch):
    monkeypatch.setenv("RAWI_BAKEOFF_DRY_RUN", "1")
    monkeypatch.setenv("RAWI_BAKEOFF_RESULTS_DIR", str(tmp_path / "results"))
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
    return notebook, tmp_path / "results"


def test_notebook_runs_top_to_bottom_on_the_sample(executed):
    notebook, results = executed
    output = _text(notebook)

    # The secrets cell reports each key without ever showing its value.
    for name in SECRETS:
        assert f"{name}: set" in output
    assert "sentinel-value-of" not in output

    # The first look shows reference against output for five clips.
    assert "<th>Reference (what was said)</th>" in output
    assert output.count("<tr>") == 1 + 5
    assert "من وين جايب هالناقة" in output

    # The full run reuses the five first look clips and runs only the sixth.
    assert "5 clips saved, running the rest" in output
    assert "1 clips run, WER 16.7 % over 6 clips" in output

    # The results table is shown and saved, with the raw transcripts kept.
    row = "| Fake model (dry run) | Built-in sample (dry run) | 16.7 | 9.1 | n/a | 6 |"
    assert row in output
    assert row in (results / "benchmark_results.md").read_text(encoding="utf-8")
    assert row in (results / "benchmark.md").read_text(encoding="utf-8")
    lines = (results / "sample" / "fake" / "transcripts.jsonl").read_text().splitlines()
    assert len(lines) == 6
    assert json.loads(lines[0])["clip_id"] == "sample-00000"


def test_notebook_is_committed_without_outputs():
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type == "code":
            assert cell.outputs == []
            assert cell.execution_count is None


def test_notebook_drops_the_github_token_before_launching_scripts():
    cells = [cell.source for cell in nbformat.read(NOTEBOOK, as_version=4).cells]
    (setup,) = [source for source in cells if "def launch(" in source]
    drop = setup.index('os.environ.pop("GITHUB_TOKEN", None)')
    assert setup.index("clone_repo(REPO)") < drop < setup.index("def launch(")


def test_notebook_reads_only_the_agreed_secret_names():
    source = "\n".join(
        cell.source for cell in nbformat.read(NOTEBOOK, as_version=4).cells
    )
    assert f"SECRET_NAMES = {list(SECRETS)!r}".replace("'", '"') in source
