"""Command line for the bake-off. The Colab notebook launches these commands.

python -m rawi_bakeoff quick-look --results-dir DIR
python -m rawi_bakeoff run --results-dir DIR
python -m rawi_bakeoff report --results-dir DIR --benchmark-md docs/benchmark.md
python -m rawi_bakeoff analyse --results-dir DIR
python -m rawi_bakeoff term-hits --results-dir DIR

Scoring a fine-tuned checkpoint, which gets a run key of its own:

python -m rawi_bakeoff run --results-dir DIR --datasets heritage_test \
    --heritage-audio DIR --checkpoint-repo OWNER/NAME \
    --checkpoint-revision FULL_COMMIT_ID --checkpoint-kind cohere_asr_v2
"""

from __future__ import annotations

import argparse
import json
import os
from collections.abc import Sequence
from pathlib import Path

from rawi_bakeoff.analysis import ANALYSIS_DIR, ANALYSIS_JSON, analyse, summary_text
from rawi_bakeoff.config import (
    CHECKPOINT_KINDS,
    DATASETS,
    DEFAULT_GLOSSARY,
    HERITAGE,
    MODELS,
    REAL_DATASETS,
    REAL_MODELS,
    ModelSpec,
    checkpoint_spec,
    model_from_identity,
    resolve_keys,
)
from rawi_bakeoff.data import (
    HERITAGE_AUDIO_ENV,
    HeritageAudioError,
    heritage_files,
    heritage_provider,
)
from rawi_bakeoff.report import (
    collect_scores,
    results_block,
    side_by_side_text,
    update_benchmark_md,
    write_results_md,
)
from rawi_bakeoff.runner import rescore, run_bakeoff, summarise
from rawi_bakeoff.samples import hits_text, term_hits
from rawi_bakeoff.store import ResultStore, RunMismatchError, write_text_atomic
from rawi_eval import (
    CURRENT_METRIC_VERSION,
    METRIC_VERSIONS,
    ORIGINAL_METRIC_VERSION,
    GlossaryTerm,
    load_glossary,
)


def _terms(path: Path) -> list[GlossaryTerm]:
    if not path.exists():
        print(f"No glossary at {path}. No heritage term will be counted.")
        return []
    terms = load_glossary(path)
    if not terms:
        print("The glossary has no terms yet. No heritage term will be counted.")
    return terms


def _checkpoint(args: argparse.Namespace) -> ModelSpec | None:
    """The fine-tuned checkpoint named on the command line, if one was."""
    given = {
        "--checkpoint-repo": args.checkpoint_repo,
        "--checkpoint-revision": args.checkpoint_revision,
        "--checkpoint-kind": args.checkpoint_kind,
    }
    if not any(given.values()):
        if args.checkpoint_label:
            raise ValueError("--checkpoint-label needs --checkpoint-repo")
        return None
    missing = [flag for flag, value in given.items() if not (value or "").strip()]
    if missing:
        # The notebook writes each of the three as a line in capitals, so the
        # message names that line too.
        lines = ", ".join(
            f"{flag} (the line {flag.strip('-').replace('-', '_').upper()} "
            "in the notebook)"
            for flag in missing
        )
        raise ValueError(
            "a checkpoint needs all three of --checkpoint-repo, "
            f"--checkpoint-revision and --checkpoint-kind. Missing: {lines}"
        )
    return checkpoint_spec(
        args.checkpoint_repo,
        args.checkpoint_revision,
        args.checkpoint_kind,
        args.checkpoint_label,
    )


def _prepare_heritage(
    args: argparse.Namespace,
    dataset_keys: Sequence[str],
    models: Sequence[ModelSpec],
) -> None:
    """Point the loader at the heritage audio and check every clip is there.

    This runs before any model is loaded, so no GPU time is spent on a
    heritage test set that cannot be scored in full. The test tones a dry
    run saves are refused for a real model: a score on them would read as a
    score on speech.
    """
    if args.heritage_audio is not None:
        os.environ[HERITAGE_AUDIO_ENV] = str(args.heritage_audio)
    if not any(DATASETS[key].source == HERITAGE for key in dataset_keys):
        return
    heritage_files(args.limit)
    if heritage_provider() == "fake" and any(model.kind != "fake" for model in models):
        raise HeritageAudioError(
            f"the heritage audio in {os.environ[HERITAGE_AUDIO_ENV]} is the test "
            "tones of a dry run, not speech. Nothing was run. Voice the set "
            "with the heritage notebook into a folder of its own, and name "
            "that folder."
        )


def _command_run(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    checkpoint = _checkpoint(args)
    # Naming a checkpoint scores that checkpoint alone, unless models are
    # asked for as well.
    requested = args.models or ("" if checkpoint else "all")
    models: list[str | ModelSpec] = []
    if requested:
        models += resolve_keys(requested, MODELS, REAL_MODELS, "model")
    if checkpoint is not None:
        models.append(checkpoint)
    dataset_keys = resolve_keys(args.datasets, DATASETS, REAL_DATASETS, "test set")
    specs = [MODELS[entry] if isinstance(entry, str) else entry for entry in models]
    _prepare_heritage(args, dataset_keys, specs)
    outcomes = run_bakeoff(
        store,
        dataset_keys,
        models,
        _terms(args.glossary),
        limit=args.limit,
        version=args.metric_version,
        final_test_scoring=args.final_test_scoring,
    )
    print(summarise(outcomes))
    print(f"\nScores are under metric version {args.metric_version}.")
    print(f"Everything is saved in {store.root}")
    return 1 if args.strict and not all(outcome.ok for outcome in outcomes) else 0


def _command_quick_look(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    resolve_keys(args.dataset, DATASETS, (), "test set")
    resolve_keys(args.model, MODELS, (), "model")
    args.limit = args.clips
    _prepare_heritage(args, [args.dataset], [MODELS[args.model]])
    outcomes = run_bakeoff(
        store,
        [args.dataset],
        [args.model],
        _terms(args.glossary),
        limit=args.clips,
        version=args.metric_version,
    )
    print()
    print(
        side_by_side_text(store, args.dataset, args.model, args.clips)
        or "No clips to show."
    )
    return 1 if args.strict and not all(outcome.ok for outcome in outcomes) else 0


def _saved_model(store: ResultStore, dataset_key: str, model_key: str):
    """The spec of a saved run: from the config, or from its identity file."""
    if model_key in MODELS:
        return MODELS[model_key]
    identity = store.load_identity(dataset_key, model_key)
    return None if identity is None else model_from_identity(identity)


def _command_report(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    terms = _terms(args.glossary)
    version = args.metric_version
    if version == ORIGINAL_METRIC_VERSION and args.benchmark_md is not None:
        # The published table was written by hand, with the Gemini row that
        # no score file holds. A report must never replace it.
        raise ValueError(
            "the metric version 1 table in the benchmark file is the published "
            "bake-off table and is not replaced by a report. Leave out "
            "--benchmark-md to rebuild the version 1 table next to the "
            f"transcripts, in {store.results_md_path(version).name}."
        )
    refused: set[tuple[str, str]] = set()
    for dataset_key, model_key in store.runs():
        model = _saved_model(store, dataset_key, model_key)
        if dataset_key not in DATASETS or model is None:
            print(f"Skipping {dataset_key}/{model_key}: not in the bake-off config.")
            continue
        try:
            rescore(store, DATASETS[dataset_key], model, terms, version)
        except RunMismatchError as error:
            refused.add((dataset_key, model_key))
            print(f"REFUSED {dataset_key}/{model_key}: {error}")
    # A refused folder gets no row, even if an older score file is in it.
    all_scores = collect_scores(
        store,
        version=version,
        include_partial=args.include_partial,
        exclude=refused,
    )
    path = write_results_md(store, all_scores, version)
    block = results_block(all_scores, version)
    if not args.quiet:
        print(block + "\n")
    print(f"Results table for metric version {version} saved to {path}")
    if refused:
        print(
            f"{len(refused)} run folder(s) were refused and are left out of the "
            "table above."
        )
    if args.benchmark_md is not None:
        if refused:
            # A table with a run missing must not be published by accident.
            print(
                f"Nothing was written into {args.benchmark_md}. Sort out the "
                "refused folders and run the report again."
            )
        else:
            update_benchmark_md(args.benchmark_md, block, version)
            print(f"Results table written into {args.benchmark_md}")
    return 1 if refused else 0


def _command_term_hits(args: argparse.Namespace) -> int:
    store = ResultStore(args.results_dir)
    resolve_keys(args.dataset, DATASETS, (), "test set")
    terms = _terms(args.glossary)
    dataset = DATASETS[args.dataset]
    shown = 0
    for dataset_key, model_key in store.runs():
        if dataset_key != args.dataset:
            continue
        model = _saved_model(store, dataset_key, model_key)
        label = model_key if model is None else model.label
        hits = term_hits(store, dataset_key, model_key, terms, top=args.top)
        print(hits_text(label, dataset.label, hits) + "\n")
        shown += 1
    if not shown:
        raise ValueError(f"no saved transcripts for {args.dataset} in {store.root}")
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
        command.add_argument(
            "--metric-version",
            type=int,
            default=CURRENT_METRIC_VERSION,
            choices=sorted(METRIC_VERSIONS),
            help="The scoring rules to use. Defaults to the newest version. "
            "Version 1 is the original bake-off metric.",
        )

    def heritage(command: argparse.ArgumentParser) -> None:
        command.add_argument(
            "--heritage-audio",
            type=Path,
            default=None,
            help="The folder the heritage notebook saved its audio in. Needed "
            f"for the heritage test set. Can also be set as {HERITAGE_AUDIO_ENV}.",
        )

    run = commands.add_parser("run", help="Score models on test sets.")
    common(run)
    heritage(run)
    run.add_argument(
        "--models",
        default=None,
        help='Comma separated keys, or "all". Defaults to "all", or to no '
        "bake-off model when a checkpoint is named.",
    )
    run.add_argument(
        "--datasets",
        default="all",
        help='Comma separated keys, or "all" for the two public test sets.',
    )
    run.add_argument("--limit", type=int, default=None, help="Only the first N clips.")
    run.add_argument(
        "--checkpoint-repo",
        default=None,
        help="Hugging Face repo of a fine-tuned checkpoint, as owner/name.",
    )
    run.add_argument(
        "--checkpoint-revision",
        default=None,
        help="The full 40 character commit ID of the checkpoint's weights.",
    )
    run.add_argument(
        "--checkpoint-kind",
        default=None,
        choices=sorted(CHECKPOINT_KINDS),
        help="The model family the checkpoint is loaded as.",
    )
    run.add_argument(
        "--checkpoint-label",
        default=None,
        help="The name shown for the checkpoint in the results table.",
    )
    run.add_argument(
        "--final-test-scoring",
        action="store_true",
        help=(
            "Allow the one final scoring of the frozen fine-tuned checkpoint on "
            "the Mixat and Casablanca Emirati test splits. Without it a "
            "fine-tuned checkpoint is refused on those test sets."
        ),
    )
    run.add_argument(
        "--strict", action="store_true", help="Exit with an error if anything failed."
    )
    run.set_defaults(handler=_command_run)

    quick = commands.add_parser(
        "quick-look", help="Run a few clips through one model and print the pairs."
    )
    common(quick)
    heritage(quick)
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

    hits = commands.add_parser(
        "term-hits",
        help="List the shortest clips where a model wrote every distinctive "
        "heritage term right. Runs no model.",
    )
    common(hits)
    hits.add_argument("--dataset", default="heritage_test")
    hits.add_argument("--top", type=int, default=10, help="Most clips per model.")
    hits.set_defaults(handler=_command_term_hits)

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
