"""Runs the heritage notebook from top to bottom as a dry run.

The dry run swaps the Azure voices for a fake voice and voices a few clips
only. Everything else is the code Colab runs.
"""

import json
from pathlib import Path

import nbformat
from nbclient import NotebookClient

from rawi_heritage import LABEL

NOTEBOOK = Path(__file__).resolve().parents[1] / "notebooks" / "heritage.ipynb"
SECRETS = ("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION")


def _text(notebook) -> str:
    """Everything the executed notebook printed or displayed."""
    parts = []
    for cell in notebook.cells:
        for output in cell.get("outputs", []):
            parts.append(output.get("text", ""))
            parts.extend(str(value) for value in output.get("data", {}).values())
    return "\n".join(parts)


def test_heritage_notebook_runs_top_to_bottom_as_a_dry_run(tmp_path, monkeypatch):
    audio = tmp_path / "audio"
    monkeypatch.setenv("RAWI_HERITAGE_DRY_RUN", "1")
    monkeypatch.setenv("RAWI_HERITAGE_AUDIO_DIR", str(audio))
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
    output = _text(notebook)

    # The secrets cell reports each key without ever showing its value.
    for name in SECRETS:
        assert f"{name}: set" in output
    assert "sentinel-value-of" not in output

    # The check runs before any audio is made, and the label is shown.
    assert LABEL in output
    assert "No sentence and no voice is shared between the two sets." in output
    assert output.index("No sentence and no voice") < output.index("== test set")

    # A few clips of each set are voiced and indexed.
    assert "== test set: 3 clips with fake voices ==" in output
    assert "== train set: 3 clips with fake voices ==" in output
    assert "Test set: 3 clips" in output
    for name in ("test", "train"):
        assert len(list((audio / name).glob("*.wav"))) == 3
        rows = (audio / name / "index.jsonl").read_text(encoding="utf-8").splitlines()
        assert len(rows) == 3
    first = json.loads(
        (audio / "test" / "index.jsonl").read_text(encoding="utf-8").splitlines()[0]
    )
    assert first["clip_id"] == "ht-001__ar-AE-FatimaNeural"
    assert first["text"] in output


def test_heritage_notebook_is_committed_without_outputs():
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type == "code":
            assert cell.outputs == []
            assert cell.execution_count is None


def test_heritage_notebook_reads_only_the_agreed_secret_names():
    source = "\n".join(
        cell.source for cell in nbformat.read(NOTEBOOK, as_version=4).cells
    )
    assert f"SECRET_NAMES = {list(SECRETS)!r}".replace("'", '"') in source
