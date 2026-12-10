"""Where results live: one folder per test set and model, usually on Drive.

    <results dir>/<dataset key>/<model key>/transcripts.jsonl
    <results dir>/<dataset key>/<model key>/scores.json
    <results dir>/benchmark_results.md

A transcript line is written, and pushed to disk, as soon as a clip is done.
If Colab disconnects in the middle of a model, the next run reads the file
and carries on from the first clip that is missing.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

TRANSCRIPTS = "transcripts.jsonl"
SCORES = "scores.json"
RESULTS_MD = "benchmark_results.md"


def write_text_atomic(path: Path, text: str) -> None:
    """Write a file so that a crash never leaves it half written."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(text, encoding="utf-8")
    os.replace(temporary, path)


class ResultStore:
    def __init__(self, root: str | Path) -> None:
        self.root = Path(root)

    def run_dir(self, dataset_key: str, model_key: str) -> Path:
        return self.root / dataset_key / model_key

    def transcripts_path(self, dataset_key: str, model_key: str) -> Path:
        return self.run_dir(dataset_key, model_key) / TRANSCRIPTS

    def scores_path(self, dataset_key: str, model_key: str) -> Path:
        return self.run_dir(dataset_key, model_key) / SCORES

    def load_records(self, dataset_key: str, model_key: str) -> dict[str, dict]:
        """Every saved clip by clip ID. A later line for a clip wins."""
        path = self.transcripts_path(dataset_key, model_key)
        records: dict[str, dict] = {}
        if not path.exists():
            return records
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    # A line cut short by a disconnect. The clip is run again.
                    continue
                records[record["clip_id"]] = record
        return records

    def append_records(
        self, dataset_key: str, model_key: str, records: list[dict]
    ) -> None:
        path = self.transcripts_path(dataset_key, model_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            for record in records:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
            handle.flush()
            os.fsync(handle.fileno())

    def load_scores(self, dataset_key: str, model_key: str) -> dict | None:
        path = self.scores_path(dataset_key, model_key)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return None

    def save_scores(self, dataset_key: str, model_key: str, scores: dict) -> None:
        write_text_atomic(
            self.scores_path(dataset_key, model_key),
            json.dumps(scores, ensure_ascii=False, indent=2) + "\n",
        )

    def runs(self) -> list[tuple[str, str]]:
        """Every (dataset key, model key) that has saved transcripts."""
        if not self.root.exists():
            return []
        return sorted(
            (path.parent.parent.name, path.parent.name)
            for path in self.root.glob(f"*/*/{TRANSCRIPTS}")
        )
