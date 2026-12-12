"""Command line for the heritage set. The Colab notebook launches these.

python -m rawi_heritage check
python -m rawi_heritage generate --out DIR
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from pathlib import Path

from rawi_eval import load_glossary
from rawi_heritage import LABEL
from rawi_heritage.generate import (
    ProviderMismatchError,
    TooManyFailuresError,
    generate,
)
from rawi_heritage.manifest import (
    DEFAULT_GLOSSARY,
    HERITAGE_DIR,
    SETS,
    TEST,
    TRAIN,
    clips,
    coverage,
    digest,
    frozen_digest,
    load_manifest,
    load_voices,
    problems,
)
from rawi_heritage.tts import (
    DEFAULT_REQUESTS_PER_MINUTE,
    SetupError,
    build_synthesizer,
)


def _checked(root: Path, glossary: Path) -> tuple[dict, list[str]]:
    """Load both manifests and list what is wrong with them."""
    manifests = {name: load_manifest(name, root) for name in SETS}
    terms = load_glossary(glossary)
    found = problems(manifests[TEST], manifests[TRAIN], load_voices(root), terms)
    if digest(TEST, root) != frozen_digest(root):
        found.append(
            "the test manifest differs from its frozen copy. It must not change "
            "once made."
        )
    return manifests, found


def _command_check(args: argparse.Namespace) -> int:
    manifests, found = _checked(args.heritage_dir, args.glossary)
    terms = load_glossary(args.glossary)
    print(LABEL)
    for name in SETS:
        sentences = manifests[name]
        covered = coverage(sentences, terms)
        voices = sorted({voice for sentence in sentences for voice in sentence.voices})
        print(
            f"{name}: {len(sentences)} sentences, {len(clips(sentences))} clips, "
            f"{len(voices)} voices, {sum(covered.values())} distinctive term "
            f"occurrences over {len(covered)} terms"
        )
    for line in found:
        print(f"PROBLEM: {line}")
    if not found:
        print("No sentence and no voice is shared between the two sets.")
    return 1 if found else 0


def _command_generate(args: argparse.Namespace) -> int:
    names = [name.strip() for name in args.sets.split(",") if name.strip()]
    unknown = [name for name in names if name not in SETS]
    if unknown or not names:
        raise ValueError(f"unknown set: {', '.join(unknown)}. Choose from: test, train")
    manifests, found = _checked(args.heritage_dir, args.glossary)
    if found:
        for line in found:
            print(f"PROBLEM: {line}")
        print("Nothing was generated. Fix the manifests first.")
        return 1
    try:
        synthesizer = build_synthesizer(
            args.provider, requests_per_minute=args.requests_per_minute
        )
    except SetupError as error:
        print(f"Cannot start: {error}. Add it in the Colab secrets panel.")
        return 2
    print(LABEL)
    code = 0
    for name in names:
        wanted = len(clips(manifests[name]))
        if args.limit is not None:
            wanted = min(wanted, args.limit)
        print(f"\n== {name} set: {wanted} clips with {synthesizer.name} voices ==")
        try:
            outcome = generate(
                args.out, name, manifests[name], synthesizer, limit=args.limit
            )
        except (SetupError, ProviderMismatchError) as error:
            print(f"  STOPPED: {error}")
            return 2
        except TooManyFailuresError as error:
            print(f"  STOPPED: {error}")
            print("  What is saved stays saved. Run again to carry on.")
            return 1
        print(
            f"  {outcome.made} made, {outcome.kept} already there, "
            f"{len(outcome.failed)} failed, {outcome.seconds / 60:.1f} minutes "
            "of audio in the folder"
        )
        if outcome.remade:
            print(
                f"  {outcome.remade} of the clips made were voiced again, because "
                "the saved audio was not of the sentence as it reads now"
            )
        for clip_id, reason in outcome.failed[:10]:
            print(f"  failed {clip_id}: {reason}")
        if not outcome.complete:
            print("  Run again to retry the clips that failed.")
            code = 1
    print(f"\nAudio is saved in {args.out}")
    return code


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rawi_heritage",
        description="The synthetic heritage set: check it and voice it.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    def common(command: argparse.ArgumentParser) -> None:
        command.add_argument(
            "--heritage-dir",
            type=Path,
            default=HERITAGE_DIR,
            help="Folder with the manifests. Defaults to ml/heritage.",
        )
        command.add_argument(
            "--glossary",
            type=Path,
            default=DEFAULT_GLOSSARY,
            help="Path to glossary.json. Defaults to the one in this repo.",
        )

    check = commands.add_parser("check", help="Check the manifests and print counts.")
    common(check)
    check.set_defaults(handler=_command_check)

    make = commands.add_parser("generate", help="Voice the sentences as WAV files.")
    common(make)
    make.add_argument(
        "--out",
        type=Path,
        required=True,
        help="Folder for the audio, usually on Google Drive. Never inside git.",
    )
    make.add_argument("--sets", default="test,train", help="test, train or both.")
    make.add_argument("--provider", default="azure", choices=("azure", "fake"))
    make.add_argument(
        "--limit", type=int, default=None, help="Only the first N clips of each set."
    )
    make.add_argument(
        "--requests-per-minute",
        type=float,
        default=DEFAULT_REQUESTS_PER_MINUTE,
        help="Pace of requests. The free Azure tier allows 20 a minute.",
    )
    make.set_defaults(handler=_command_generate)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.handler(args)
    except ValueError as error:
        print(f"Error: {error}")
        return 2
