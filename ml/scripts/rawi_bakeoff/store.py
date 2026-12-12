"""Where results live: one folder per test set and model, usually on Drive.

    <results dir>/<dataset key>/<model key>/run.json
    <results dir>/<dataset key>/<model key>/transcripts.jsonl
    <results dir>/<dataset key>/<model key>/scores.json        metric version 1
    <results dir>/<dataset key>/<model key>/scores.v3.json     metric version 3
    <results dir>/benchmark_results.md                         metric version 1
    <results dir>/benchmark_results.v3.md                      metric version 3

Every later metric version N has files of its own, named the same way.

A transcript line is written, and pushed to disk, as soon as a clip is done.
If Colab disconnects in the middle of a model, the next run reads the file
and carries on from the first clip that is missing.

`run.json` says which model, and which revision of it, the transcripts in a
folder came from. A folder is never shared between two models or revisions:
`check_identity` refuses, so one model's saved transcripts can never be
scored under another model's name.

Scores made under metric version 1, the original bake-off metric, keep the
file names they always had. Every later version has its number in the name,
so scoring under new rules never replaces an older file.
"""

from __future__ import annotations

import json
import os
from collections.abc import Iterable, Mapping
from pathlib import Path

from rawi_eval import ORIGINAL_METRIC_VERSION

TRANSCRIPTS = "transcripts.jsonl"
SCORES = "scores.json"
RESULTS_MD = "benchmark_results.md"
RUN_IDENTITY = "run.json"


class RunMismatchError(RuntimeError):
    """A results folder holds transcripts of another model or revision."""


def scores_name(metric_version: int) -> str:
    if metric_version == ORIGINAL_METRIC_VERSION:
        return SCORES
    return f"scores.v{metric_version}.json"


def results_md_name(metric_version: int) -> str:
    if metric_version == ORIGINAL_METRIC_VERSION:
        return RESULTS_MD
    return f"benchmark_results.v{metric_version}.md"


def _shown(model_id: object, revision: object) -> str:
    return f"{model_id} at revision {revision}" if revision else f"{model_id}"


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

    def scores_path(
        self, dataset_key: str, model_key: str, metric_version: int
    ) -> Path:
        return self.run_dir(dataset_key, model_key) / scores_name(metric_version)

    def results_md_path(self, metric_version: int) -> Path:
        return self.root / results_md_name(metric_version)

    def identity_path(self, dataset_key: str, model_key: str) -> Path:
        return self.run_dir(dataset_key, model_key) / RUN_IDENTITY

    def load_identity(self, dataset_key: str, model_key: str) -> dict | None:
        path = self.identity_path(dataset_key, model_key)
        if not path.exists():
            return None
        try:
            identity = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return None
        return identity if isinstance(identity, dict) else None

    def save_identity(
        self, dataset_key: str, model_key: str, identity: Mapping[str, object]
    ) -> None:
        write_text_atomic(
            self.identity_path(dataset_key, model_key),
            json.dumps(dict(identity), ensure_ascii=False, indent=2) + "\n",
        )

    def check_identity(
        self,
        dataset_key: str,
        model_key: str,
        model_id: str,
        revision: str | None,
        records: Iterable[Mapping[str, object]],
    ) -> None:
        """Refuse a folder whose transcripts came from another model or revision.

        Both the identity file and every saved transcript are checked, so a
        folder from before identity files existed is covered too. A
        transcript saved without a revision came from a model that was run
        without a pinned one.
        """
        folder = self.run_dir(dataset_key, model_key)
        wanted = _shown(model_id, revision)
        identity = self.load_identity(dataset_key, model_key)
        found: tuple[object, object] | None = None
        if identity is not None and (
            identity.get("model_id") != model_id
            or (identity.get("revision") or None) != revision
        ):
            found = (identity.get("model_id"), identity.get("revision"))
        if found is None:
            for record in records:
                saved_id = record.get("model_id", model_id)
                saved_revision = record.get("revision") or None
                if saved_id != model_id or saved_revision != revision:
                    found = (saved_id, saved_revision)
                    break
        if found is not None:
            raise RunMismatchError(
                f"{folder} holds transcripts made by {_shown(*found)}, not by "
                f"{wanted}. Nothing was run or scored. Give this model its "
                "own run key, or move that folder away, and run again."
            )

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

    def load_scores(
        self, dataset_key: str, model_key: str, metric_version: int
    ) -> dict | None:
        path = self.scores_path(dataset_key, model_key, metric_version)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            return None

    def save_scores(
        self, dataset_key: str, model_key: str, scores: dict, metric_version: int
    ) -> None:
        write_text_atomic(
            self.scores_path(dataset_key, model_key, metric_version),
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
