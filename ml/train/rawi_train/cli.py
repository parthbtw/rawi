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

    train = commands.add_parser("train", help="Train one base on a clip store.")
    train.add_argument("--base", choices=list(BASES), required=True)
    train.add_argument("--store", type=Path, required=True)
    train.add_argument("--run-dir", type=Path, required=True)
    train.add_argument("--model-ref")
    train.add_argument("--max-steps", type=int)
    train.add_argument("--epochs", type=float, default=1.0)
    train.add_argument("--batch-size", type=int)
    train.add_argument("--learning-rate", type=float)
    train.add_argument("--checkpoint-minutes", type=float, default=20.0)
    train.add_argument("--workers", type=int, default=0)
    train.add_argument("--fresh", action="store_true")
    train.add_argument("--measure", action="store_true")
    train.add_argument("--result", type=Path)

    push = commands.add_parser("push-scratch", help="Push a run to the scratch repo.")
    push.add_argument("--base", choices=list(BASES), required=True)
    push.add_argument("--store", type=Path, required=True)
    push.add_argument("--run-dir", type=Path, required=True)
    push.add_argument("--work-dir", type=Path, required=True)
    push.add_argument("--name", required=True)
    push.add_argument("--model-ref")
    push.add_argument("--hub-dir", type=Path)
    push.add_argument("--result", type=Path)
    return parser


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

    if args.command == "train":
        if args.checkpoint_minutes > 30:
            raise SystemExit("Checkpoints must be at most 30 minutes apart.")
        result = stages.run_train(
            base_key=args.base,
            store_dir=args.store,
            run_dir=args.run_dir,
            model_ref=args.model_ref,
            max_steps=args.max_steps,
            epochs=args.epochs,
            batch_size=args.batch_size,
            learning_rate=args.learning_rate,
            checkpoint_minutes=args.checkpoint_minutes,
            workers=args.workers,
            fresh=args.fresh,
            with_measure=args.measure,
        )
    else:
        result = stages.run_push_scratch(
            base_key=args.base,
            store_dir=args.store,
            run_dir=args.run_dir,
            work_dir=args.work_dir,
            name=args.name,
            model_ref=args.model_ref,
            hub_dir=args.hub_dir,
        )
    stages.write_result(args.result, result)
    return 0
