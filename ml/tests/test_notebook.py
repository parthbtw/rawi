"""Runs the Colab notebooks from top to bottom as a dry run.

The dry run swaps the real test sets for the built-in sample clips and the
real models for the fake one. Everything else is the code Colab runs: the
same cells launch the same scripts, which save, resume, score and report.
"""

import json
import re
from pathlib import Path

import nbformat
import pytest
from nbclient import NotebookClient

NOTEBOOKS = Path(__file__).resolve().parents[1] / "notebooks"
NOTEBOOK = NOTEBOOKS / "bakeoff.ipynb"
ANALYSIS_NOTEBOOK = NOTEBOOKS / "analysis.ipynb"
SECRETS = ("HF_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "GITHUB_TOKEN")


def _text(notebook) -> str:
    """Everything the executed notebook printed or displayed."""
    parts = []
    for cell in notebook.cells:
        for output in cell.get("outputs", []):
            parts.append(output.get("text", ""))
            parts.extend(str(value) for value in output.get("data", {}).values())
    return "\n".join(parts)


def _execute(path, tmp_path, monkeypatch):
    """Run one notebook as a dry run. Returns it with the results folder."""
    monkeypatch.setenv("RAWI_BAKEOFF_DRY_RUN", "1")
    monkeypatch.setenv("RAWI_BAKEOFF_RESULTS_DIR", str(tmp_path / "results"))
    for name in SECRETS:
        monkeypatch.setenv(name, f"sentinel-value-of-{name}")
    notebook = nbformat.read(path, as_version=4)
    client = NotebookClient(
        notebook,
        timeout=180,
        kernel_name="python3",
        resources={"metadata": {"path": str(path.parent)}},
    )
    client.execute()
    return notebook, tmp_path / "results"


@pytest.fixture
def executed(tmp_path, monkeypatch):
    return _execute(NOTEBOOK, tmp_path, monkeypatch)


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
    # The notebook reads the repo's real glossary, which the glossary thread
    # owns and fills, so the heritage column is checked for shape only.
    # Its values are pinned in test_scoring.py with a glossary of their own.
    row = re.compile(
        r"\| Fake model \(dry run\) \| Built-in sample \(dry run\) "
        r"\| 16\.7 \| 16\.7 \| 9\.1 \| (none in the references|\d+ of \d+) \| 6 \|"
    )
    shown = row.search(output)
    assert shown
    assert "Metric version 3." in output
    for name in ("benchmark_results.v3.md", "benchmark.md"):
        saved = row.search((results / name).read_text(encoding="utf-8"))
        assert saved and saved.group(0) == shown.group(0)
    lines = (results / "sample" / "fake" / "transcripts.jsonl").read_text().splitlines()
    assert len(lines) == 6
    assert json.loads(lines[0])["clip_id"] == "sample-00000"


def test_analysis_notebook_runs_top_to_bottom_on_the_sample(tmp_path, monkeypatch):
    notebook, results = _execute(ANALYSIS_NOTEBOOK, tmp_path, monkeypatch)
    output = _text(notebook)

    assert '"And" written as a word of its own: Built-in sample (dry run)' in output
    assert "Demo clip candidates: Built-in sample (dry run)" in output
    assert (
        "sample / fake (metric version 3): WER 16.7, CER 9.1, clips 6, failed 0"
        in output
    )
    assert "sentinel-value-of" not in output

    saved = json.loads(
        (results / "analysis" / "rawi_analysis.json").read_text(encoding="utf-8")
    )
    assert saved["runs"] == [["sample", "fake"]]
    assert saved["and_check"][0]["dataset"] == "sample"
    assert saved["demo_candidates"]["dataset"] == "sample"
    assert "rawi_analysis.json" in output


@pytest.mark.parametrize("path", [NOTEBOOK, ANALYSIS_NOTEBOOK], ids=lambda p: p.name)
def test_notebook_is_committed_without_outputs(path):
    notebook = nbformat.read(path, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type == "code":
            assert cell.outputs == []
            assert cell.execution_count is None


def test_analysis_notebook_reads_no_secret():
    source = "\n".join(
        cell.source for cell in nbformat.read(ANALYSIS_NOTEBOOK, as_version=4).cells
    )
    for name in SECRETS:
        assert name not in source
    assert "userdata" not in source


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
