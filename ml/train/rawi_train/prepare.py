"""Builds the clip stores the full runs train on and score against.

Each source is split in two stores: `train` and `dev`. The dev clips are the
ids committed in `ml/train/data_lists`. A clip stays out of both stores when
it is unusable (too short, too long or without text) or when the screen
found more speech in it than its transcript holds. A clip whose transcript is
longer than Whisper can take as labels is left out of the train store.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable, Collection, Iterable, Mapping
from pathlib import Path

from rawi_train import dev_split
from rawi_train.config import BASES, LANGUAGE, SOURCES, WHISPER_LABEL_TOKENS
from rawi_train.data import (
    Clip,
    clips_from_rows,
    open_rows,
    sample_source_clips,
    save_store,
)
from rawi_train.screen import ScreenRow

REPORT = "prepare.json"
PARTS = ("train", "dev")
# Dry runs and tests: how many made up clips each source gets, how many of
# them are dev clips and which rows the made up screen flags.
_SAMPLE = {
    "mixat_train": {"clips": 24, "dev": 6, "flagged": (3, 11)},
    "casablanca_uae_validation": {"clips": 12, "dev": 4, "flagged": ()},
}


class ListMismatchError(RuntimeError):
    """Raised when the data and the committed lists do not describe each other."""


def store_path(stores_dir: Path, source_key: str, part: str) -> Path:
    if part not in PARTS:
        raise ValueError(f"A store is one of {PARTS}, not {part!r}.")
    return stores_dir / source_key / part


def whisper_label_check(token: str | None = None) -> Callable[[str], bool]:
    """A check that says whether a transcript is too long for Whisper's labels.

    It downloads the tokenizer files of the pinned Whisper base, a few
    megabytes, and no weights.
    """
    from transformers import AutoTokenizer

    base = BASES["whisper-large-v3"]
    tokenizer = AutoTokenizer.from_pretrained(
        base.model_id, revision=base.revision, token=token
    )
    tokenizer.set_prefix_tokens(language=LANGUAGE, task="transcribe")
    # The start token is not part of the labels, so it does not count.
    limit = WHISPER_LABEL_TOKENS + 1
    return lambda text: len(tokenizer(text).input_ids) > limit


def _never(text: str) -> bool:
    return False


def partition(
    clips: Iterable[Clip | None],
    screen: Mapping[str, ScreenRow],
    dev_ids: Collection[str],
    too_long: Callable[[str], bool] = _never,
) -> tuple[list[Clip], list[Clip], dict[str, int]]:
    """Sort the clips of one source into train clips and dev clips."""
    wanted = set(dev_ids)
    flagged_dev = sorted(
        clip_id
        for clip_id in wanted
        if clip_id not in screen or screen[clip_id].extra_speech
    )
    if flagged_dev:
        raise ListMismatchError(
            f"Dev clips must be screened and clean, these are not: {flagged_dev[:5]}"
        )
    train: list[Clip] = []
    dev: list[Clip] = []
    counts = {
        "rows": 0,
        "unusable": 0,
        "extra_speech": 0,
        "not_screened": 0,
        "too_long": 0,
    }
    for clip in clips:
        counts["rows"] += 1
        if clip is None:
            counts["unusable"] += 1
        elif clip.id not in screen:
            counts["not_screened"] += 1
        elif clip.id in wanted:
            dev.append(clip)
        elif screen[clip.id].extra_speech:
            counts["extra_speech"] += 1
        elif too_long(clip.text):
            counts["too_long"] += 1
        else:
            train.append(clip)
    missing = sorted(wanted - {clip.id for clip in dev})
    if missing:
        raise ListMismatchError(
            f"{len(missing)} dev clips are not in the data, for example "
            f"{missing[:3]}. The dev list belongs to another revision."
        )
    counts.update(train=len(train), dev=len(dev))
    return train, dev, counts


def sample_source(
    source_key: str,
) -> tuple[list[Clip], dict[str, ScreenRow], list[str]]:
    """Made up clips, screen results and dev ids for one source."""
    plan = _SAMPLE[source_key]
    clips = sample_source_clips(source_key, plan["clips"], seed=len(source_key))
    screen = {
        clip.id: ScreenRow(
            id=clip.id,
            seconds=round(clip.duration, 2),
            reference_words=len(clip.text.split()),
            substitutions=0,
            deletions=0,
            insertions=8 if index in plan["flagged"] else 0,
        )
        for index, clip in enumerate(clips)
    }
    dev_ids = dev_split.choose_dev(
        dev_split.eligible_ids(screen), plan["dev"], dev_split.DEV_SEED
    )
    return clips, screen, dev_ids


def _hours(clips: Iterable[Clip]) -> float:
    return round(sum(clip.duration for clip in clips) / 3600, 3)


def _lists_hash(screen: Mapping[str, ScreenRow], dev_ids: Collection[str]) -> str:
    flagged = sorted(clip_id for clip_id, row in screen.items() if row.extra_speech)
    text = json.dumps([sorted(screen), flagged, sorted(dev_ids)])
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def prepare_source(
    source_key: str,
    stores_dir: Path,
    *,
    sample: bool = False,
    lists: Path = dev_split.LISTS,
    token: str | None = None,
    too_long: Callable[[str], bool] = _never,
) -> dict[str, object]:
    """Build the train and dev stores of one source. Returns the counts."""
    source = SOURCES[source_key]
    if sample:
        clips, screen, dev_ids = sample_source(source_key)
        rows: Iterable[Clip | None] = clips
        expected = len(clips)
    else:
        screen = dev_split.read_screen(dev_split.screen_path(source_key, lists))
        dev_ids = dev_split.read_dev_ids(source_key, lists)
        rows = clips_from_rows(source, open_rows(source, streaming=False, token=token))
        expected = source.expected_clips
    lists_hash = _lists_hash(screen, dev_ids)
    report_path = stores_dir / source_key / REPORT
    if report_path.is_file():
        saved = json.loads(report_path.read_text(encoding="utf-8"))
        if saved.get("lists_hash") == lists_hash and saved.get("sample") == sample:
            return {**saved, "reused": True}

    train, dev, counts = partition(rows, screen, dev_ids, too_long)
    if counts["rows"] != expected:
        raise ListMismatchError(
            f"{source.label} has {counts['rows']} rows, {expected} were expected."
        )
    save_store(store_path(stores_dir, source_key, "train"), train)
    save_store(store_path(stores_dir, source_key, "dev"), dev)
    report = {
        "source": source_key,
        "sample": sample,
        "lists_hash": lists_hash,
        **counts,
        "train_hours": _hours(train),
        "dev_hours": _hours(dev),
    }
    # Written last, so a store cut off half way is built again.
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return {**report, "reused": False}
