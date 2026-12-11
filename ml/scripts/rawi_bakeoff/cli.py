"""Command line for the bake-off. The Colab notebook launches these commands.

python -m rawi_bakeoff quick-look --results-dir DIR
python -m rawi_bakeoff run --results-dir DIR
python -m rawi_bakeoff report --results-dir DIR --benchmark-md docs/benchmark.md
python -m rawi_bakeoff analyse --results-dir DIR
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from pathlib import Path

from rawi_bakeoff.analysis import ANALYSIS_DIR, ANALYSIS_JSON, analyse, summary_text
from rawi_bakeoff.config import (
    DATASETS,
    DEFAULT_GLOSSARY,
    MODELS,
    REAL_DATASETS,
    REAL_MODELS,
    resolve_keys,
)
from rawi_bakeoff.report import (
    collect_scores,
    results_block,
    side_by_side_text,
    update_benchmark_md,
    write_results_md,
)
from rawi_bakeoff.runner import rescore, run_bakeoff, summarise
from rawi_bakeoff.store import ResultStore, write_text_atomic
from rawi_eval import GlossaryTerm, load_glossary


def _terms(path: Path) -> list[GlossaryTerm]:
    if not path.exists():
        print(f"No glossary at {path}. Heritage term accuracy will be n/a.")
        return []
    terms = load_glossary(path)
    if not terms:
        print("The glossary has no terms yet. Heritage term accuracy will be n/a.")
    return terms


def _command_run(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    outcomes = run_bakeoff(
        store,
        resolve_keys(args.datasets, DATASETS, REAL_DATASETS, "test set"),
        resolve_keys(args.models, MODELS, REAL_MODELS, "model"),
        _terms(args.glossary),
        limit=args.limit,
    )
    print(summarise(outcomes))
    print(f"\nEverything is saved in {store.root}")
    return 1 if args.strict and not all(outcome.ok for outcome in outcomes) else 0


def _command_quick_look(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    resolve_keys(args.dataset, DATASETS, (), "test set")
    resolve_keys(args.model, MODELS, (), "model")
    outcomes = run_bakeoff(
        store, [args.dataset], [args.model], _terms(args.glossary), limit=args.clips
    )
    print()
    print(
        side_by_side_text(store, args.dataset, args.model, args.clips)
        or "No clips to show."
    )
    return 1 if args.strict and not all(outcome.ok for outcome in outcomes) else 0


def _command_report(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    terms = _terms(args.glossary)
    for dataset_key, model_key in store.runs():
        if dataset_key not in DATASETS or model_key not in MODELS:
            print(f"Skipping {dataset_key}/{model_key}: not in the bake-off config.")
            continue
        rescore(store, DATASETS[dataset_key], MODELS[model_key], terms)
    all_scores = collect_scores(store, include_partial=args.include_partial)
    path = write_results_md(store, all_scores)
    block = results_block(all_scores)
    if not args.quiet:
        print(block + "\n")
    print(f"Results table saved to {path}")
    if args.benchmark_md is not None:
        update_benchmark_md(args.benchmark_md, block)
        print(f"Results table written into {args.benchmark_md}")
    return 0


def _command_analyse(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    saved = sorted({dataset for dataset, _ in store.runs()})
    if not saved:
        raise ValueError(f"no saved transcripts in {store.root}")
    if args.and_datasets.strip() == "all":
        and_datasets = saved
    else:
        and_datasets = resolve_keys(args.and_datasets, DATASETS, (), "test set")
    demo = None if args.demo_dataset == "none" else args.demo_dataset
    if demo is not None:
        resolve_keys(demo, DATASETS, (), "test set")
    analysis = analyse(store, and_datasets, demo, top=args.top)
    path = args.out or store.root / ANALYSIS_DIR / ANALYSIS_JSON
    write_text_atomic(path, json.dumps(analysis, ensure_ascii=False, indent=1) + "\n")
    print(summary_text(analysis, show_clips=args.show_clips))
    print(f"\nThe full analysis is saved to {path}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rawi_bakeoff",
        description="Score speech models, unchanged, on the Emirati test sets.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    def common(command: argparse.ArgumentParser) -> None:
        command.add_argument(
            "--results-dir",
            type=Path,
            required=True,
            help="Folder for transcripts and scores, usually on Google Drive.",
        )
        command.add_argument(
            "--glossary",
            type=Path,
            default=DEFAULT_GLOSSARY,
            help="Path to glossary.json. Defaults to the one in this repo.",
        )

    run = commands.add_parser("run", help="Score models on test sets.")
    common(run)
    run.add_argument("--models", default="all", help='Comma separated keys, or "all".')
    run.add_argument(
        "--datasets", default="all", help='Comma separated keys, or "all".'
    )
    run.add_argument("--limit", type=int, default=None, help="Only the first N clips.")
    run.add_argument(
        "--strict", action="store_true", help="Exit with an error if anything failed."
    )
    run.set_defaults(handler=_command_run)

    quick = commands.add_parser(
        "quick-look", help="Run a few clips through one model and print the pairs."
    )
    common(quick)
    quick.add_argument("--model", default="openai-gpt-transcribe")
    quick.add_argument("--dataset", default="casablanca_uae_test")
    quick.add_argument("--clips", type=int, default=5)
    quick.add_argument("--strict", action="store_true")
    quick.set_defaults(handler=_command_quick_look)

    report = commands.add_parser(
        "report", help="Rebuild scores and the results table from saved transcripts."
    )
    common(report)
    report.add_argument(
        "--benchmark-md",
        type=Path,
        default=None,
        help="A benchmark.md file to write the results table into.",
    )
    report.add_argument(
        "--quiet", action="store_true", help="Do not print the results table."
    )
    report.add_argument(
        "--include-partial",
        action="store_true",
        help="Also list runs that cover only part of a test set.",
    )
    report.set_defaults(handler=_command_report)

    look = commands.add_parser(
        "analyse",
        help='Measure the effect of a standalone "and", list demo clip '
        "candidates and collect the saved scores. Runs no model.",
    )
    look.add_argument(
        "--results-dir",
        type=Path,
        required=True,
        help="Folder that holds the saved transcripts, usually on Google Drive.",
    )
    look.add_argument(
        "--and-datasets",
        default="all",
        help='Test sets for the "and" check: comma separated keys, or "all" '
        "for every test set with saved transcripts.",
    )
    look.add_argument(
        "--demo-dataset",
        default="mixat_test",
        help='Test set to list demo clip candidates from, or "none".',
    )
    look.add_argument("--top", type=int, default=60, help="Most candidates to save.")
    look.add_argument(
        "--show-clips", type=int, default=25, help="Most candidates to print."
    )
    look.add_argument(
        "--out", type=Path, default=None, help="Where to save the analysis file."
    )
    look.set_defaults(handler=_command_analyse)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.handler(args)
    except ValueError as error:
        print(f"Error: {error}")
        return 2
