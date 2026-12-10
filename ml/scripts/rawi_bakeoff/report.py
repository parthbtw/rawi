"""Turning saved scores into the results table and the side by side view."""

from __future__ import annotations

import html
from collections.abc import Sequence
from pathlib import Path

from rawi_bakeoff.config import DATASETS, MODELS
from rawi_bakeoff.store import RESULTS_MD, ResultStore, write_text_atomic
from rawi_eval import wer

START_MARKER = "<!-- results:start -->"
END_MARKER = "<!-- results:end -->"

_HEADER = (
    "| Model | Test set | WER % | CER % | Heritage term accuracy % | Clips | Terms |",
    "| --- | --- | --- | --- | --- | --- | --- |",
)
_EMPTY_ROW = "| No results yet | | | | | | |"


def percent(rate: float | None) -> str:
    """A rate as a percentage with one decimal place, or n/a when undefined."""
    return "n/a" if rate is None else f"{rate * 100:.1f}"


def _order(scores: dict) -> tuple[int, float, str]:
    datasets = list(DATASETS)
    position = (
        datasets.index(scores["dataset"])
        if scores["dataset"] in datasets
        else len(datasets)
    )
    rate = scores["wer"]["rate"]
    return (position, float("inf") if rate is None else rate, scores["model_label"])


def collect_scores(store: ResultStore, *, include_partial: bool = False) -> list[dict]:
    """Saved scores, best WER first within each test set.

    Runs on only part of a test set, such as the five clip first look, are
    left out unless `include_partial` is set. Their numbers are too noisy to
    sit next to full results. A run in which no clip succeeded is always left
    out: that is a model that did not work, not a model that scored 100 %.
    """
    found = []
    for dataset_key, model_key in store.runs():
        scores = store.load_scores(dataset_key, model_key)
        if scores is None:
            continue
        if scores.get("clips_failed", 0) >= scores.get("clips", 0):
            continue
        if scores.get("requested_clips") is not None and not include_partial:
            continue
        found.append(scores)
    return sorted(found, key=_order)


def results_block(all_scores: Sequence[dict]) -> str:
    """The markdown that goes between the results markers of docs/benchmark.md."""
    lines = list(_HEADER)
    notes: list[str] = []
    for scores in all_scores:
        lines.append(
            "| "
            + " | ".join(
                (
                    scores["model_label"],
                    scores["dataset_label"],
                    percent(scores["wer"]["rate"]),
                    percent(scores["cer"]["rate"]),
                    percent(scores["heritage"]["accuracy"]),
                    str(scores["clips"]),
                    str(scores["heritage"]["total"]),
                )
            )
            + " |"
        )
        name = f"{scores['model_label']} on {scores['dataset_label']}"
        if scores.get("requested_clips") is not None:
            notes.append(f"- {name}: only the first {scores['clips']} clips were run.")
        elif not scores.get("complete") and not scores.get("clips_failed"):
            notes.append(f"- {name}: the run has not finished, clips are missing.")
        if scores.get("clips_failed"):
            notes.append(
                f"- {name}: {scores['clips_failed']} clips failed and count as "
                "empty transcripts. Run the notebook again to retry them."
            )
    if not all_scores:
        lines.append(_EMPTY_ROW)
    if all_scores and all(scores["heritage"]["total"] == 0 for scores in all_scores):
        notes.append(
            "- Heritage term accuracy is n/a because no glossary term occurs in "
            "the references yet. It fills in when the report is rebuilt after "
            "the glossary has terms."
        )
    if notes:
        lines += ["", *notes]

    alternates = [
        (scores, column, rates)
        for scores in all_scores
        for column, rates in scores.get("alternate_references", {}).items()
    ]
    if alternates:
        lines += [
            "",
            "Mixat writes the English words of mixed speech in Latin letters. A "
            "model that writes them in Arabic letters is marked wrong in the "
            "table above. The rows below score the same transcripts against "
            "Mixat's second reference, where those words are in Arabic letters.",
            "",
            "| Model | Test set | Reference | WER % | CER % |",
            "| --- | --- | --- | --- | --- |",
        ]
        for scores, column, rates in alternates:
            lines.append(
                f"| {scores['model_label']} | {scores['dataset_label']} | {column} "
                f"| {percent(rates['wer']['rate'])} | {percent(rates['cer']['rate'])} |"
            )
    return "\n".join(lines)


def update_benchmark_md(path: Path, block: str) -> None:
    """Replace what sits between the results markers of a benchmark.md file."""
    text = path.read_text(encoding="utf-8")
    start = text.find(START_MARKER)
    end = text.find(END_MARKER)
    if start == -1 or end == -1 or end < start:
        raise ValueError(f"{path} has no results markers to write between")
    updated = text[: start + len(START_MARKER)] + "\n\n" + block + "\n\n" + text[end:]
    write_text_atomic(path, updated)


def write_results_md(store: ResultStore, all_scores: Sequence[dict]) -> Path:
    """Save the results table next to the transcripts, as a file of its own."""
    path = store.root / RESULTS_MD
    write_text_atomic(path, "# Bake-off results\n\n" + results_block(all_scores) + "\n")
    return path


def _clip_rows(
    store: ResultStore, dataset_key: str, model_key: str, clips: int
) -> list[dict]:
    records = sorted(
        store.load_records(dataset_key, model_key).values(),
        key=lambda record: record["index"],
    )[:clips]
    rows = []
    for record in records:
        hypothesis = record.get("hypothesis", "")
        if record.get("error"):
            hypothesis = f"[failed: {record['error']}]"
        rate = wer([record["reference"]], [record.get("hypothesis", "")]).rate
        rows.append(
            {
                "clip_id": record["clip_id"],
                "reference": record["reference"],
                "hypothesis": hypothesis,
                "wer": percent(rate),
            }
        )
    return rows


def side_by_side_text(
    store: ResultStore, dataset_key: str, model_key: str, clips: int = 5
) -> str:
    """Reference against model output, one pair per clip, for a terminal."""
    lines = []
    for row in _clip_rows(store, dataset_key, model_key, clips):
        lines += [
            f"{row['clip_id']}  (word error rate {row['wer']} %)",
            f"  reference: {row['reference']}",
            f"  model:     {row['hypothesis']}",
            "",
        ]
    return "\n".join(lines)


def side_by_side_html(
    results_dir: str | Path, dataset_key: str, model_key: str, clips: int = 5
) -> str:
    """Reference against model output as a plain HTML table, for the notebook."""
    store = ResultStore(results_dir)
    model_label = MODELS[model_key].label if model_key in MODELS else model_key
    cell = 'style="text-align: right; direction: rtl; padding: 6px 12px;"'
    body = "".join(
        "<tr>"
        f"<td>{html.escape(row['clip_id'])}</td>"
        f"<td {cell}>{html.escape(row['reference'])}</td>"
        f"<td {cell}>{html.escape(row['hypothesis'])}</td>"
        f"<td>{row['wer']}</td>"
        "</tr>"
        for row in _clip_rows(store, dataset_key, model_key, clips)
    )
    return (
        "<table><thead><tr>"
        "<th>Clip</th><th>Reference (what was said)</th>"
        f"<th>{html.escape(model_label)}</th><th>WER %</th>"
        f"</tr></thead><tbody>{body}</tbody></table>"
    )
