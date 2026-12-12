"""A closer look at saved bake-off transcripts. No model is run here.

Three questions are answered from the transcripts already on Drive:

1. How much does it matter that some references write the word for "and"
   (the letter waw) as a word of its own, where models attach it to the next
   word? Every run is scored as published and again with a standalone waw
   joined to the word after it, in reference and model output alike.
2. Which short clips show one model clearly wrong while another is close?
   These are candidates for playback in the app and in the people test.
   They are never used to train, tune or choose a model.
3. What are the saved scores of every run? They are copied into the output
   so the results table can be written into the repo without retyping.
4. Do some references hold less than was said? In the Mixat training data
   some clips carry more speech than their transcript. If the test clips do
   too, every model is charged insertions for words that were really
   spoken. Each run's errors are split into substitutions, deletions and
   insertions, and clips where every model wrote clearly more words than
   the reference are counted and listed.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime

from rawi_bakeoff.config import DATASETS, MODELS
from rawi_bakeoff.store import ResultStore
from rawi_eval import METRIC_VERSIONS, ORIGINAL_METRIC_VERSION, cer, normalise, wer

WAW = "\N{ARABIC LETTER WAW}"
ANALYSIS_DIR = "analysis"
ANALYSIS_JSON = "rawi_analysis.json"

_LATIN = re.compile(r"[a-z]")


def join_standalone_and(text: str) -> str:
    """Attach each waw that stands alone to the word that follows it.

    `text` must already be normalised. A waw at the very end has no word to
    join and is left as it is.
    """
    words = text.split()
    joined: list[str] = []
    carried = ""
    for position, word in enumerate(words):
        if word == WAW and position + 1 < len(words):
            carried += WAW
            continue
        joined.append(carried + word)
        carried = ""
    return " ".join(joined)


def _standalone_and(text: str) -> int:
    """How many joins `join_standalone_and` would make in normalised text."""
    words = text.split()
    return sum(1 for word in words[:-1] if word == WAW)


def _label(key: str, known: dict) -> str:
    return known[key].label if key in known else key


def _pairs(store: ResultStore, dataset_key: str, model_key: str) -> list[dict]:
    """Saved clips of one run in order, with normalised reference and output.

    A clip whose transcription failed counts as an empty output, as it does
    in the published scores. It is marked as failed, so that a timeout is
    never shown as a model mishearing a clip.
    """
    records = sorted(
        store.load_records(dataset_key, model_key).values(),
        key=lambda record: record["index"],
    )
    return [
        {
            "clip_id": record["clip_id"],
            "source_id": record.get("source_id"),
            "duration_s": record.get("duration_s"),
            "failed": bool(record.get("error")),
            "reference_raw": record["reference"],
            "hypothesis_raw": "" if record.get("error") else record["hypothesis"],
            "reference": normalise(record["reference"]),
            "hypothesis": normalise(
                "" if record.get("error") else record.get("hypothesis", "")
            ),
        }
        for record in records
    ]


def and_check(store: ResultStore, dataset_key: str, *, examples: int = 5) -> dict:
    """Score each run of one test set as published and with "and" joined."""
    runs = [model for dataset, model in store.runs() if dataset == dataset_key]
    rows = []
    reference_stats: dict | None = None
    shown: list[dict] = []
    for model_key in runs:
        pairs = _pairs(store, dataset_key, model_key)
        if not pairs:
            continue
        references = [pair["reference"] for pair in pairs]
        hypotheses = [pair["hypothesis"] for pair in pairs]
        joined_references = [join_standalone_and(text) for text in references]
        joined_hypotheses = [join_standalone_and(text) for text in hypotheses]
        if reference_stats is None:
            single_letters = Counter(
                word for text in references for word in text.split() if len(word) == 1
            )
            reference_stats = {
                "clips": len(references),
                "words": sum(len(text.split()) for text in references),
                "standalone_and": sum(_standalone_and(text) for text in references),
                "clips_with_standalone_and": sum(
                    1 for text in references if _standalone_and(text)
                ),
                "single_letter_words": dict(single_letters.most_common(10)),
            }
        if len(shown) < examples:
            for pair in pairs:
                if _standalone_and(pair["reference"]) and len(shown) < examples:
                    shown.append(
                        {
                            "clip_id": pair["clip_id"],
                            "model": model_key,
                            "reference": pair["reference"],
                            "hypothesis": pair["hypothesis"],
                        }
                    )
        before_wer = wer(references, hypotheses)
        after_wer = wer(joined_references, joined_hypotheses)
        before_cer = cer(references, hypotheses)
        after_cer = cer(joined_references, joined_hypotheses)
        rows.append(
            {
                "model": model_key,
                "model_label": _label(model_key, MODELS),
                "clips": len(pairs),
                "standalone_and_in_output": sum(
                    _standalone_and(text) for text in hypotheses
                ),
                "wer": before_wer.rate,
                "wer_joined": after_wer.rate,
                "wer_errors": before_wer.errors,
                "wer_errors_joined": after_wer.errors,
                "reference_words": before_wer.reference_length,
                "reference_words_joined": after_wer.reference_length,
                "cer": before_cer.rate,
                "cer_joined": after_cer.rate,
            }
        )
    rows.sort(key=lambda row: (row["wer"] is None, row["wer"] or 0.0))
    return {
        "dataset": dataset_key,
        "dataset_label": _label(dataset_key, DATASETS),
        "references": reference_stats,
        "models": rows,
        "examples": shown,
    }


def extra_speech_check(
    store: ResultStore,
    dataset_key: str,
    *,
    extra_words: int = 3,
    examples: int = 15,
) -> dict:
    """Split each run's word errors by kind, and find clips that may hold
    more speech than their reference.

    A clip is flagged when every model that transcribed it wrote at least
    `extra_words` more words than the reference has. One model adding words
    is that model's mistake. All models adding words to the same clip points
    at the reference. Nothing is rescored or removed here: this only
    measures how large the pattern is.
    """
    runs = [model for dataset, model in store.runs() if dataset == dataset_key]
    rows = []
    extra_by_clip: dict[str, dict[str, int]] = {}
    clip_info: dict[str, dict] = {}
    for model_key in runs:
        pairs = _pairs(store, dataset_key, model_key)
        if not pairs:
            continue
        rate = wer(
            [pair["reference"] for pair in pairs],
            [pair["hypothesis"] for pair in pairs],
        )
        errors = rate.errors
        rows.append(
            {
                "model": model_key,
                "model_label": _label(model_key, MODELS),
                "wer": rate.rate,
                "substitutions": rate.substitutions,
                "deletions": rate.deletions,
                "insertions": rate.insertions,
                "reference_words": rate.reference_length,
                "insertion_share_of_errors": (
                    rate.insertions / errors if errors else None
                ),
            }
        )
        for pair in pairs:
            reference_words = len(pair["reference"].split())
            if not reference_words:
                continue
            extra = len(pair["hypothesis"].split()) - reference_words
            extra_by_clip.setdefault(pair["clip_id"], {})[model_key] = extra
            clip_info.setdefault(
                pair["clip_id"],
                {
                    "clip_id": pair["clip_id"],
                    "seconds": pair["duration_s"],
                    "reference_words": reference_words,
                    "reference": pair["reference_raw"],
                    "outputs": {},
                },
            )["outputs"][model_key] = pair["hypothesis_raw"]
    scored = [model["model"] for model in rows]
    flagged = []
    if len(scored) >= 2:
        for clip, extras in extra_by_clip.items():
            if len(extras) == len(scored) and min(extras.values()) >= extra_words:
                flagged.append(
                    {**clip_info[clip], "fewest_extra_words": min(extras.values())}
                )
    flagged.sort(key=lambda clip: (-clip["fewest_extra_words"], clip["clip_id"]))
    rows.sort(key=lambda row: (row["wer"] is None, row["wer"] or 0.0))
    return {
        "dataset": dataset_key,
        "dataset_label": _label(dataset_key, DATASETS),
        "models": rows,
        "extra_words": extra_words,
        "clips": len(extra_by_clip),
        "clips_flagged": len(flagged),
        "flagged_reference_words": sum(clip["reference_words"] for clip in flagged),
        "flagged_clip_ids": [clip["clip_id"] for clip in flagged],
        "examples": flagged[:examples],
    }


def demo_candidates(
    store: ResultStore,
    dataset_key: str,
    *,
    min_seconds: float = 3.0,
    max_seconds: float = 15.0,
    min_words: int = 4,
    wrong_from: float = 0.5,
    close_to: float = 0.15,
    top: int = 60,
) -> dict:
    """Short clips where one model is clearly wrong and another is close.

    A clip is listed when its worst model has a word error rate of at least
    `wrong_from` and its best model at most `close_to`. Only clips that every
    saved run of the test set transcribed are considered. A clip that failed
    for any model, such as a timeout, is left out and counted, because its
    empty output is not something the model heard.
    """
    runs = [model for dataset, model in store.runs() if dataset == dataset_key]
    by_model = {
        model_key: {
            pair["clip_id"]: pair for pair in _pairs(store, dataset_key, model_key)
        }
        for model_key in runs
    }
    by_model = {key: pairs for key, pairs in by_model.items() if pairs}
    if len(by_model) < 2:
        return {
            "dataset": dataset_key,
            "dataset_label": _label(dataset_key, DATASETS),
            "models": sorted(by_model),
            "considered": 0,
            "matching": 0,
            "failed_clips_left_out": 0,
            "clips": [],
        }
    shared = set.intersection(*(set(pairs) for pairs in by_model.values()))
    first = next(iter(by_model.values()))
    found = []
    considered = 0
    left_out = 0
    for clip_id in sorted(shared):
        clip = first[clip_id]
        duration = clip["duration_s"]
        words = len(clip["reference"].split())
        if duration is None or not min_seconds <= duration <= max_seconds:
            continue
        if words < min_words:
            continue
        if any(pairs[clip_id]["failed"] for pairs in by_model.values()):
            left_out += 1
            continue
        considered += 1
        outputs = {}
        for model_key, pairs in by_model.items():
            pair = pairs[clip_id]
            rate = wer([pair["reference"]], [pair["hypothesis"]]).rate
            outputs[model_key] = {
                "wer": rate,
                "text": pair["hypothesis_raw"],
            }
        rates = {
            key: value["wer"]
            for key, value in outputs.items()
            if value["wer"] is not None
        }
        if len(rates) < 2:
            continue
        worst = max(rates, key=lambda key: rates[key])
        best = min(rates, key=lambda key: rates[key])
        if rates[worst] < wrong_from or rates[best] > close_to:
            continue
        found.append(
            {
                "clip_id": clip_id,
                "source_id": clip["source_id"],
                "duration_s": duration,
                "words": words,
                "has_latin_letters": bool(_LATIN.search(clip["reference"])),
                "reference": clip["reference_raw"],
                "worst_model": worst,
                "worst_wer": rates[worst],
                "best_model": best,
                "best_wer": rates[best],
                "gap": rates[worst] - rates[best],
                "outputs": outputs,
            }
        )
    found.sort(key=lambda row: (-row["gap"], row["duration_s"], row["clip_id"]))
    return {
        "dataset": dataset_key,
        "dataset_label": _label(dataset_key, DATASETS),
        "models": sorted(by_model),
        "considered": considered,
        "matching": len(found),
        "failed_clips_left_out": left_out,
        "limits": {
            "min_seconds": min_seconds,
            "max_seconds": max_seconds,
            "min_words": min_words,
            "wrong_from": wrong_from,
            "close_to": close_to,
        },
        "clips": found[:top],
    }


def saved_scores(store: ResultStore) -> dict:
    """Every saved score file, and the results tables saved next to them.

    Scores of every metric version are collected. Each one carries its
    version number, and a file from before versions existed is version 1.
    """
    scores = []
    tables = {}
    for version in sorted(METRIC_VERSIONS):
        for dataset_key, model_key in store.runs():
            saved = store.load_scores(dataset_key, model_key, version)
            if saved is not None:
                scores.append({"metric_version": version, **saved})
        table_path = store.results_md_path(version)
        if table_path.exists():
            tables[str(version)] = table_path.read_text(encoding="utf-8")
    return {
        "scores": scores,
        "results_md": tables.get(str(ORIGINAL_METRIC_VERSION)),
        "results_md_by_version": tables,
    }


def analyse(
    store: ResultStore,
    and_datasets: Sequence[str],
    demo_dataset: str | None,
    *,
    top: int = 60,
) -> dict:
    """Everything this module measures, as one dictionary ready to save."""
    return {
        "made_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "runs": [list(run) for run in store.runs()],
        "and_check": [and_check(store, key) for key in and_datasets],
        "extra_speech_check": [extra_speech_check(store, key) for key in and_datasets],
        "demo_candidates": (
            None
            if demo_dataset is None
            else demo_candidates(store, demo_dataset, top=top)
        ),
        **saved_scores(store),
    }


def _percent(rate: float | None) -> str:
    return "n/a" if rate is None else f"{rate * 100:.1f}"


def _change(before: float | None, after: float | None) -> str:
    if before is None or after is None:
        return "n/a"
    return f"{(after - before) * 100:+.1f}"


def summary_text(analysis: dict, *, show_clips: int = 25) -> str:
    """The analysis as plain text, for reading in the notebook."""
    lines: list[str] = []
    for check in analysis["and_check"]:
        lines += [
            "",
            f'== "And" written as a word of its own: {check["dataset_label"]} ==',
        ]
        stats = check["references"]
        if stats is None:
            lines.append("  No saved transcripts for this test set.")
            continue
        lines.append(
            f"  References: {stats['standalone_and']} standalone in "
            f"{stats['clips_with_standalone_and']} of {stats['clips']} clips "
            f"({stats['words']} words)"
        )
        letters = ", ".join(
            f"{letter} x{count}"
            for letter, count in stats["single_letter_words"].items()
        )
        lines.append(f"  One letter words in the references: {letters or 'none'}")
        lines.append(
            "  model | standalone in output | WER % | WER % joined | change "
            "| CER % | CER % joined | change"
        )
        for row in check["models"]:
            lines.append(
                f"  {row['model']} | {row['standalone_and_in_output']} "
                f"| {_percent(row['wer'])} | {_percent(row['wer_joined'])} "
                f"| {_change(row['wer'], row['wer_joined'])} "
                f"| {_percent(row['cer'])} | {_percent(row['cer_joined'])} "
                f"| {_change(row['cer'], row['cer_joined'])}"
            )
        for example in check["examples"]:
            lines += [
                f"  example {example['clip_id']} ({example['model']})",
                f"    reference: {example['reference']}",
                f"    model:     {example['hypothesis']}",
            ]

    for check in analysis.get("extra_speech_check", []):
        lines += ["", f"== Kinds of word error: {check['dataset_label']} =="]
        lines.append(
            "  model | WER % | substitutions | deletions | insertions "
            "| insertions as % of errors"
        )
        for row in check["models"]:
            lines.append(
                f"  {row['model']} | {_percent(row['wer'])} "
                f"| {row['substitutions']} | {row['deletions']} "
                f"| {row['insertions']} "
                f"| {_percent(row['insertion_share_of_errors'])}"
            )
        lines.append(
            f"  Clips where every model wrote at least {check['extra_words']} "
            f"more words than the reference: {check['clips_flagged']} of "
            f"{check['clips']} ({check['flagged_reference_words']} reference words)"
        )
        for clip in check["examples"][:5]:
            seconds = "?" if clip["seconds"] is None else f"{clip['seconds']:.1f}"
            lines += [
                f"  example {clip['clip_id']}  {seconds} s, "
                f"{clip['reference_words']} reference words, every model "
                f"at least {clip['fewest_extra_words']} more",
                f"    reference: {clip['reference']}",
            ]
            for model_key, output in clip["outputs"].items():
                lines.append(f"    {model_key}: {output}")

    demo = analysis["demo_candidates"]
    if demo is not None:
        lines += ["", f"== Demo clip candidates: {demo['dataset_label']} =="]
        lines.append(
            f"  {demo.get('matching', 0)} of {demo['considered']} short clips have one "
            "model clearly wrong and another close. Largest gap first."
        )
        if demo.get("failed_clips_left_out"):
            lines.append(
                f"  {demo['failed_clips_left_out']} short clips were left out because "
                "a transcription failed for at least one model."
            )
        for clip in demo["clips"][:show_clips]:
            mark = " [has Latin letters]" if clip["has_latin_letters"] else ""
            lines += [
                "",
                f"  {clip['clip_id']}  {clip['duration_s']:.1f} s, "
                f"{clip['words']} words{mark}",
                f"    reference: {clip['reference']}",
            ]
            ordered = sorted(
                clip["outputs"].items(),
                key=lambda item: (item[1]["wer"] is None, item[1]["wer"] or 0.0),
            )
            for model_key, output in ordered:
                lines.append(
                    f"    {_percent(output['wer']):>5} %  {model_key}: {output['text']}"
                )

    lines += ["", "== Saved scores =="]
    for scores in analysis["scores"]:
        heritage = scores.get("heritage", {})
        lines.append(
            f"  {scores.get('dataset')} / {scores.get('model')} "
            f"(metric version {scores.get('metric_version')}): "
            f"WER {_percent(scores['wer']['rate'])}, "
            f"CER {_percent(scores['cer']['rate'])}, "
            f"clips {scores.get('clips')}, failed {scores.get('clips_failed')}, "
            f"heritage {heritage.get('matched')} of {heritage.get('total')}"
        )
    if not analysis["scores"]:
        lines.append("  None found.")
    return "\n".join(lines).lstrip("\n")
