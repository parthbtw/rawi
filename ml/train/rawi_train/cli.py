"""Command line entry: `python -m rawi_train <command>`."""

from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Sequence
from pathlib import Path

from rawi_train.config import BASES, READ_TOKEN_ENV, SOURCES


def _base_keys(value: str) -> list[str]:
    keys = list(BASES) if value == "all" else [key.strip() for key in value.split(",")]
    unknown = [key for key in keys if key not in BASES]
    if unknown:
        raise argparse.ArgumentTypeError(
            f"Unknown base {unknown}. Choose from: {', '.join(BASES)}."
        )
    return keys


def _source_keys(value: str) -> list[str]:
    keys = [key.strip() for key in value.split(",")]
    unknown = [key for key in keys if key not in SOURCES]
    if unknown:
        raise argparse.ArgumentTypeError(
            f"Unknown source {unknown}. Choose from: {', '.join(SOURCES)}."
        )
    return keys


def _learning_rate(value: str) -> float:
    try:
        rate = float(value)
    except ValueError:
        rate = 0.0
    if not 0 < rate < 1:
        raise argparse.ArgumentTypeError(
            f"{value!r} is not a learning rate. Give a number such as 5e-6."
        )
    return rate


_SWITCH = ("on", "off")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="rawi_train", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    check = commands.add_parser("early-check", help="Prove a long run will work.")
    check.add_argument("--bases", type=_base_keys, default=list(BASES))
    check.add_argument("--work-dir", type=Path, required=True)
    check.add_argument("--drive-dir", type=Path, required=True)
    check.add_argument("--clips", type=int, default=16)
    check.add_argument("--dry-run", action="store_true")
    check.add_argument("--hub-dir", type=Path)

    fetch = commands.add_parser("fetch-clips", help="Save the first clips of a source.")
    fetch.add_argument("--source", choices=list(SOURCES), required=True)
    fetch.add_argument("--count", type=int, required=True)
    fetch.add_argument("--store", type=Path, required=True)
    fetch.add_argument("--result", type=Path)

    screen = commands.add_parser(
        "screen", help="Find clips with more speech than their transcript."
    )
    screen.add_argument("--source", choices=list(SOURCES), required=True)
    screen.add_argument("--output", type=Path, required=True)
    screen.add_argument("--batch-size", type=int, default=8)

    lists = commands.add_parser(
        "write-lists", help="Write the screen table and dev ids of a source."
    )
    lists.add_argument("--source", choices=list(SOURCES), required=True)
    lists.add_argument("--screen-output", type=Path, required=True)

    prepare = commands.add_parser("prepare", help="Build the train and dev stores.")
    prepare.add_argument("--stores", type=Path, required=True)
    prepare.add_argument("--sources", type=_source_keys, default=list(SOURCES))
    prepare.add_argument("--sample", action="store_true")
    prepare.add_argument(
        "--heritage-dir",
        type=Path,
        help="The folder with the heritage training clips, to build its stores.",
    )
    prepare.add_argument("--result", type=Path)

    train = commands.add_parser("train", help="Train one base model.")
    train.add_argument("--base", choices=list(BASES), required=True)
    data = train.add_mutually_exclusive_group(required=True)
    data.add_argument("--store", type=Path, help="One store, for the early check.")
    data.add_argument("--stores", type=Path, help="The prepared stores: a full run.")
    where = train.add_mutually_exclusive_group(required=True)
    where.add_argument("--run-dir", type=Path)
    where.add_argument("--drive-dir", type=Path, help="Run under <drive>/runs.")
    train.add_argument("--casablanca", choices=_SWITCH, default="on")
    train.add_argument("--noise", choices=_SWITCH, default="off")
    train.add_argument(
        "--pauses",
        choices=_SWITCH,
        default="off",
        help="Train with waits, quieter speech and clips that have no speech.",
    )
    train.add_argument(
        "--heritage",
        choices=_SWITCH,
        default="off",
        help="Also train on the synthetic heritage training clips.",
    )
    train.add_argument(
        "--pause-word-limit",
        type=int,
        help="Dry runs with tiny random models only. A real run leaves it out.",
    )
    train.add_argument("--model-ref")
    train.add_argument("--tiny-dir", type=Path, help="Dry runs: use a tiny model.")
    train.add_argument("--max-steps", type=int)
    train.add_argument("--epochs", type=float, default=1.0)
    train.add_argument("--batch-size", type=int)
    train.add_argument(
        "--learning-rate",
        type=_learning_rate,
        help="Peak learning rate. Left out, the base uses its usual one.",
    )
    train.add_argument("--evals-per-epoch", type=int, default=2)
    train.add_argument("--dev-batch-size", type=int)
    train.add_argument("--dev-max-new-tokens", type=int)
    train.add_argument("--checkpoint-minutes", type=float, default=25.0)
    train.add_argument("--workers", type=int, default=0)
    train.add_argument("--fresh", action="store_true")
    train.add_argument("--measure", action="store_true")
    train.add_argument("--result", type=Path)

    select = commands.add_parser("select", help="Apply the selection rule.")
    select.add_argument("--drive-dir", type=Path, required=True)
    select.add_argument("--pause-word-limit", type=int, help="Dry runs only.")
    select.add_argument("--result", type=Path)

    winner = commands.add_parser(
        "push-winner", help="Push the rule's winner to the winner repo."
    )
    winner.add_argument("--drive-dir", type=Path, required=True)
    winner.add_argument("--stores", type=Path, required=True)
    winner.add_argument("--work-dir", type=Path, required=True)
    winner.add_argument("--dev-max-new-tokens", type=int)
    winner.add_argument("--export-tolerance", type=float)
    winner.add_argument("--pause-word-limit", type=int, help="Dry runs only.")
    winner.add_argument("--hub-dir", type=Path)
    winner.add_argument("--result", type=Path)

    push = commands.add_parser("push-scratch", help="Push a run to the scratch repo.")
    push.add_argument("--base", choices=list(BASES), required=True)
    clips = push.add_mutually_exclusive_group(required=True)
    clips.add_argument("--store", type=Path)
    clips.add_argument("--stores", type=Path)
    run = push.add_mutually_exclusive_group(required=True)
    run.add_argument("--run-dir", type=Path)
    run.add_argument("--drive-dir", type=Path, help="A full run under <drive>/runs.")
    push.add_argument("--casablanca", choices=_SWITCH, default="on")
    push.add_argument("--noise", choices=_SWITCH, default="off")
    push.add_argument("--pauses", choices=_SWITCH, default="off")
    push.add_argument("--heritage", choices=_SWITCH, default="off")
    push.add_argument("--epochs", type=float, default=1.0)
    push.add_argument(
        "--learning-rate",
        type=_learning_rate,
        help="The learning rate the run was started with, which names its folder.",
    )
    push.add_argument("--work-dir", type=Path, required=True)
    push.add_argument("--name")
    push.add_argument("--best", action="store_true")
    push.add_argument("--model-ref")
    push.add_argument("--hub-dir", type=Path)
    push.add_argument("--result", type=Path)
    return parser


def run_name(
    base: str,
    casablanca: str,
    noise: str,
    epochs: float,
    learning_rate: float | None = None,
    pauses: str = "off",
    heritage: str = "off",
) -> str:
    """The folder name of a full run, which spells out its settings.

    The pauses switch, the heritage switch and the learning rate are part of
    the name only when they are not the usual ones (both switches off, the
    rate of the base), so the runs made before they could be chosen keep
    their folders and a run with another setting can never write into one of
    them.
    """
    name = f"{base}--casablanca-{casablanca}--noise-{noise}--epochs-{epochs:g}"
    if pauses == "on":
        name = f"{name}--pauses-on"
    if heritage == "on":
        name = f"{name}--heritage-on"
    if learning_rate is None or learning_rate == BASES[base].learning_rate:
        return name
    return f"{name}--lr-{learning_rate!r}"


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.command == "early-check":
        from rawi_train.early_check import run_early_check

        return run_early_check(
            base_keys=args.bases,
            work_dir=args.work_dir,
            drive_dir=args.drive_dir,
            clip_count=args.clips,
            dry_run=args.dry_run,
            hub_dir=args.hub_dir,
        )

    from rawi_train import stages

    if args.command == "fetch-clips":
        from rawi_train.data import first_clips, save_store

        token = os.environ.get(READ_TOKEN_ENV) or None
        clips = first_clips(SOURCES[args.source], args.count, token=token)
        save_store(args.store, clips)
        seconds = round(sum(clip.duration for clip in clips), 1)
        stages.write_result(args.result, {"clips": len(clips), "seconds": seconds})
        print(f"Saved {len(clips)} clips ({seconds} s of audio).", flush=True)
        # Reading a dataset as a stream leaves helper threads behind that can
        # crash Python while it shuts down, after all the work is saved. This
        # step runs as its own process and ends it here, at once.
        sys.stderr.flush()
        os._exit(0)

    if args.command == "screen":
        from rawi_train import screen
        from rawi_train.adapters import load_adapter
        from rawi_train.data import clips_from_rows, open_rows

        token = os.environ.get(READ_TOKEN_ENV) or None
        adapter = load_adapter(
            screen.SCREEN_KIND,
            screen.SCREEN_MODEL,
            revision=screen.SCREEN_REVISION,
            token=token,
        ).to(stages.pick_device())
        source = SOURCES[args.source]
        rows = open_rows(source, streaming=False, token=token)
        clips = clips_from_rows(source, rows)
        count = screen.screen_clips(adapter, clips, args.output, args.batch_size)
        print(f"Screened {count} clips of {source.label}.", flush=True)
        return 0

    if args.command == "write-lists":
        from rawi_train import dev_split

        rows = dev_split.rows_from_screen_output(args.screen_output)
        count = dev_split.write_lists(args.source, rows)
        print(f"Wrote {len(rows)} screen rows and {count} dev ids.", flush=True)
        return 0

    if args.command == "prepare":
        result = stages.run_prepare(
            stores_dir=args.stores,
            source_keys=args.sources,
            sample=args.sample,
            heritage_dir=args.heritage_dir,
        )
    elif args.command == "train":
        if args.checkpoint_minutes > 30:
            raise SystemExit("Checkpoints must be at most 30 minutes apart.")
        if args.store is not None and args.run_dir is None:
            raise SystemExit("A run on one store needs --run-dir.")
        limit = stages.pause_check.WORD_LIMIT
        if args.pause_word_limit not in (None, limit) and args.tiny_dir is None:
            raise SystemExit(
                "--pause-word-limit is for dry runs with tiny models only "
                "(--tiny-dir). A real run uses the limit of the pause gate, "
                f"{limit}."
            )
        if args.store is not None and args.heritage == "on":
            raise SystemExit("--heritage on needs the prepared stores (--stores).")
        run_dir = args.run_dir
        if run_dir is None:
            name = run_name(
                args.base,
                args.casablanca,
                args.noise,
                args.epochs,
                args.learning_rate,
                args.pauses,
                args.heritage,
            )
            run_dir = args.drive_dir / stages.RUNS / name
        model_ref = args.model_ref
        if args.tiny_dir is not None:
            from rawi_train.tiny import build_tiny

            tiny = args.tiny_dir / args.base
            if not (tiny / "config.json").is_file():
                build_tiny(BASES[args.base], tiny)
            model_ref = str(tiny)
        extra = {}
        if args.dev_max_new_tokens is not None:
            extra["dev_max_new_tokens"] = args.dev_max_new_tokens
        if args.pause_word_limit is not None:
            extra["pause_word_limit"] = args.pause_word_limit
        result = stages.run_train(
            base_key=args.base,
            store_dir=args.store,
            stores_dir=args.stores,
            run_dir=run_dir,
            casablanca=args.casablanca == "on",
            noise=args.noise == "on",
            pauses=args.pauses == "on",
            heritage_on=args.heritage == "on",
            model_ref=model_ref,
            max_steps=args.max_steps,
            epochs=args.epochs,
            batch_size=args.batch_size,
            learning_rate=args.learning_rate,
            evals_per_epoch=args.evals_per_epoch,
            dev_batch_size=args.dev_batch_size,
            checkpoint_minutes=args.checkpoint_minutes,
            workers=args.workers,
            fresh=args.fresh,
            with_measure=args.measure,
            **extra,
        )
    elif args.command == "select":
        extra = {}
        if args.pause_word_limit is not None:
            extra["pause_word_limit"] = args.pause_word_limit
        result = stages.run_select(drive_dir=args.drive_dir, **extra)
    elif args.command == "push-winner":
        extra = {}
        if args.dev_max_new_tokens is not None:
            extra["dev_max_new_tokens"] = args.dev_max_new_tokens
        if args.export_tolerance is not None:
            extra["export_tolerance"] = args.export_tolerance
        if args.pause_word_limit is not None:
            extra["pause_word_limit"] = args.pause_word_limit
        result = stages.run_push_winner(
            drive_dir=args.drive_dir,
            stores_dir=args.stores,
            work_dir=args.work_dir,
            hub_dir=args.hub_dir,
            **extra,
        )
    else:
        run_dir, name = args.run_dir, args.name
        if run_dir is None:
            folder = run_name(
                args.base,
                args.casablanca,
                args.noise,
                args.epochs,
                args.learning_rate,
                args.pauses,
                args.heritage,
            )
            run_dir = args.drive_dir / stages.RUNS / folder
            name = name or f"{stages.RUNS}/{folder}"
        if not name:
            raise SystemExit("A push from --run-dir needs --name.")
        result = stages.run_push_scratch(
            base_key=args.base,
            store_dir=args.store,
            stores_dir=args.stores,
            run_dir=run_dir,
            work_dir=args.work_dir,
            name=name,
            best=args.best,
            model_ref=args.model_ref,
            hub_dir=args.hub_dir,
        )
    stages.write_result(args.result, result)
    return 0
