"""Turning saved scores into the results table and the side by side view.

Every table is built from the scores of one metric version and says which
one. Baseline and fine-tuned rows are only ever listed together when they
were scored under the same version.
"""

from __future__ import annotations

import html
from collections.abc import Collection, Sequence
from pathlib import Path

from rawi_bakeoff.config import DATASETS, HERITAGE, MODELS
from rawi_bakeoff.scoring import changes_the_text
from rawi_bakeoff.store import ResultStore, RunMismatchError, write_text_atomic
from rawi_eval import ORIGINAL_METRIC_VERSION, metric_version, wer
from rawi_heritage import LABEL as HERITAGE_NOTE

# The markers of metric version 1, the original bake-off table.
START_MARKER = "<!-- results:start -->"
END_MARKER = "<!-- results:end -->"

_ORIGINAL_HEADER = (
    "| Model | Test set | WER % | CER % | Heritage term accuracy % | Clips | Terms |",
    "| --- | --- | --- | --- | --- | --- | --- |",
)
_ORIGINAL_EMPTY_ROW = "| No results yet | | | | | | |"
_HEADER = (
    "| Model | Test set | WER % | CER % | Distinctive heritage terms | Clips |",
    "| --- | --- | --- | --- | --- | --- |",
)
_EMPTY_ROW = "| No results yet | | | | | |"
# A version that changes the text it compares shows the plain WER next to its
# own, so the number first published is never out of sight.
_PLAIN_HEADER = (
    "| Model | Test set | WER % | WER % plain | CER % "
    "| Distinctive heritage terms | Clips |",
    "| --- | --- | --- | --- | --- | --- | --- |",
)
_PLAIN_EMPTY_ROW = "| No results yet | | | | | | |"
_PLAIN_NOTE = (
    "- WER % plain scores the same transcripts under the rules of metric "
    "version 1, as first published."
)
# Why the newer number of a version is the one to compare models by.
_WHY = {
    3: (
        '- Some references write "and" as a word of its own where models '
        "attach it to the next word, and the plain number counts that "
        "spelling as errors although the word was heard right. WER % treats "
        "both spellings alike, so it is the fair comparison between models."
    ),
}


def markers(version: int) -> tuple[str, str]:
    """The comments in benchmark.md that the table of one version sits between."""
    if version == ORIGINAL_METRIC_VERSION:
        return START_MARKER, END_MARKER
    return f"<!-- results-v{version}:start -->", f"<!-- results-v{version}:end -->"


def version_line(version: int) -> str:
    """The sentence that opens every table and names its metric version."""
    return f"Metric version {version}. {metric_version(version).summary}"


def matched_of_total(heritage: dict) -> str:
    """Heritage terms as matched out of total, never as a bare percentage."""
    if not heritage.get("total"):
        return "none in the references"
    return f"{heritage['matched']} of {heritage['total']}"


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


def _scores_match_folder(
    store: ResultStore, dataset_key: str, model_key: str, scores: dict
) -> bool:
    """Whether the folder still holds the run that these scores name.

    A score file can outlive its transcripts, for example when a folder was
    refused because it holds another model's or revision's clips. Such a file
    must not put a row in a table.
    """
    model_id = scores.get("model_id")
    if not isinstance(model_id, str):
        return False
    # A folder copied by hand under another key still names its first key.
    if scores.get("model") != model_key:
        return False
    try:
        store.check_identity(
            dataset_key,
            model_key,
            model_id,
            scores.get("model_revision") or None,
            store.load_records(dataset_key, model_key).values(),
        )
    except RunMismatchError:
        return False
    return True


def collect_scores(
    store: ResultStore,
    *,
    version: int,
    include_partial: bool = False,
    exclude: Collection[tuple[str, str]] = (),
) -> list[dict]:
    """Saved scores of one metric version, best WER first within each test set.

    Runs on only part of a test set, such as the five clip first look, are
    left out unless `include_partial` is set. Their numbers are too noisy to
    sit next to full results. A run in which no clip succeeded is always left
    out: that is a model that did not work, not a model that scored 100 %.

    A run is also left out when its folder no longer holds the transcripts of
    the model and revision its score file names, or when it is in `exclude`,
    the (test set, model) pairs that the report refused to score.
    """
    found = []
    for dataset_key, model_key in store.runs():
        if (dataset_key, model_key) in exclude:
            continue
        scores = store.load_scores(dataset_key, model_key, version)
        if scores is None:
            continue
        if not _scores_match_folder(store, dataset_key, model_key, scores):
            continue
        # A file from before versions existed is version 1. Anything else in
        # the wrong file is left out instead of being mislabelled.
        if scores.get("metric_version", ORIGINAL_METRIC_VERSION) != version:
            continue
        if scores.get("clips_failed", 0) >= scores.get("clips", 0):
            continue
        if scores.get("requested_clips") is not None and not include_partial:
            continue
        found.append(scores)
    return sorted(found, key=_order)


def _row(scores: dict, version: int) -> str:
    cells = [
        scores["model_label"],
        scores["dataset_label"],
        percent(scores["wer"]["rate"]),
    ]
    if changes_the_text(version):
        plain = (scores.get("plain") or {}).get("wer") or {}
        cells.append(percent(plain.get("rate")))
    cells.append(percent(scores["cer"]["rate"]))
    if version == ORIGINAL_METRIC_VERSION:
        cells += [
            percent(scores["heritage"]["accuracy"]),
            str(scores["clips"]),
            str(scores["heritage"]["total"]),
        ]
    else:
        cells += [matched_of_total(scores["heritage"]), str(scores["clips"])]
    return "| " + " | ".join(cells) + " |"


def results_block(all_scores: Sequence[dict], version: int) -> str:
    """The markdown that goes between the results markers of docs/benchmark.md."""
    original = version == ORIGINAL_METRIC_VERSION
    plain = changes_the_text(version)
    lines = [version_line(version), ""]
    if original:
        lines += _ORIGINAL_HEADER
    else:
        lines += _PLAIN_HEADER if plain else _HEADER
    notes: list[str] = []
    if plain:
        notes.append(_PLAIN_NOTE)
        if version in _WHY:
            notes.append(_WHY[version])
    for scores in all_scores:
        lines.append(_row(scores, version))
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
        if original:
            lines.append(_ORIGINAL_EMPTY_ROW)
        else:
            lines.append(_PLAIN_EMPTY_ROW if plain else _EMPTY_ROW)
    if original:
        if all_scores and all(
            scores["heritage"]["total"] == 0 for scores in all_scores
        ):
            notes.append(
                "- Heritage term accuracy is n/a because no glossary term occurs "
                "in the references yet. It fills in when the report is rebuilt "
                "after the glossary has terms."
            )
    elif all_scores:
        notes.append(
            "- Distinctive heritage terms: of the times a distinctive glossary "
            "term is said in the references, how many the model also wrote, "
            "as matched of total. Everyday words such as the words for dates "
            "or majlis are not counted."
        )
        heritage_sets = [
            key for key, spec in DATASETS.items() if spec.source == HERITAGE
        ]
        if any(scores["dataset"] in heritage_sets for scores in all_scores):
            notes.append(f"- The heritage test set: {HERITAGE_NOTE}")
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


def update_benchmark_md(path: Path, block: str, version: int) -> None:
    """Replace the table of one metric version in a benchmark.md file.

    Each version has its own pair of markers, so writing the table of one
    version never touches the published table of another.
    """
    start_marker, end_marker = markers(version)
    text = path.read_text(encoding="utf-8")
    start = text.find(start_marker)
    end = text.find(end_marker)
    if start == -1 or end == -1 or end < start:
        raise ValueError(
            f"{path} has no results markers for metric version {version} "
            f"to write between ({start_marker} and {end_marker})"
        )
    updated = text[: start + len(start_marker)] + "\n\n" + block + "\n\n" + text[end:]
    write_text_atomic(path, updated)


def write_results_md(
    store: ResultStore, all_scores: Sequence[dict], version: int
) -> Path:
    """Save the results table next to the transcripts, as a file of its own."""
    path = store.results_md_path(version)
    write_text_atomic(
        path, "# Bake-off results\n\n" + results_block(all_scores, version) + "\n"
    )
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
    identity = store.load_identity(dataset_key, model_key) or {}
    model_label = (
        MODELS[model_key].label
        if model_key in MODELS
        else str(identity.get("model_label") or model_key)
    )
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
