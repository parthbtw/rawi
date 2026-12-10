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


def _parse_line(line: bytes) -> dict | None:
    """One transcript line as a record, or None if it is blank or cut short."""
    if not line.strip():
        return None
    try:
        record = json.loads(line.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    if not isinstance(record, dict) or "clip_id" not in record:
        return None
    return record


def _repair_tail(path: Path, *, window: int = 1 << 16) -> None:
    """Make sure the next record starts on a line of its own.

    A disconnect can leave the last line without its line break. If that line
    is a whole record it is kept and closed. If it was cut short it is
    removed, so the clip is simply run again. Only the end of the file is
    read, widening the window until it holds the start of the last line.
    """
    if not path.exists():
        return
    with path.open("r+b") as handle:
        size = handle.seek(0, os.SEEK_END)
        if size == 0:
            return
        while True:
            start = max(0, size - window)
            handle.seek(start)
            data = handle.read(size - start)
            if data.endswith(b"\n"):
                return
            last_break = data.rfind(b"\n")
            if last_break != -1 or start == 0:
                break
            window *= 2
        tail = data[last_break + 1 :]
        if _parse_line(tail) is not None:
            handle.seek(0, os.SEEK_END)
            handle.write(b"\n")
        else:
            handle.truncate(start + last_break + 1)
        handle.flush()
        os.fsync(handle.fileno())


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
        # Read as bytes: a disconnect can cut the last line anywhere, even in
        # the middle of an Arabic letter, and that must not stop the file
        # from loading.
        for line in path.read_bytes().split(b"\n"):
            record = _parse_line(line)
            if record is not None:
                records[record["clip_id"]] = record
        return records

    def append_records(
        self, dataset_key: str, model_key: str, records: list[dict]
    ) -> None:
        path = self.transcripts_path(dataset_key, model_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        _repair_tail(path)
        with path.open("ab") as handle:
            for record in records:
                line = json.dumps(record, ensure_ascii=False) + "\n"
                handle.write(line.encode("utf-8"))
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
