"""Loading the test sets as clips: audio bytes plus the reference transcript.

The test splits are read only to be transcribed and scored. Nothing here feeds
a training or tuning step.

The heritage test set is different from the two public test sets: its
sentences are the frozen manifest in ml/heritage, and its audio is text to
speech saved on Drive by the heritage notebook. It is synthetic and has not
been checked by a native speaker.
"""

from __future__ import annotations

import os
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from rawi_bakeoff.audio import TARGET_RATE, encode_wav
from rawi_bakeoff.config import DATASETS, HERITAGE, SAMPLE, DatasetSpec
from rawi_heritage import manifest as heritage_manifest
from rawi_heritage.generate import saved_provider

# Asking for this many clips or fewer streams them instead of downloading the
# whole split, so the five clip first look starts in seconds.
STREAMING_LIMIT = 50


@dataclass(frozen=True)
class Clip:
    clip_id: str
    index: int
    audio: bytes
    reference: str
    source_id: str | None = None
    extra_references: Mapping[str, str] = field(default_factory=dict)


def clip_id(spec: DatasetSpec, index: int) -> str:
    """A stable ID: the dataset key and the clip's position in the split."""
    return f"{spec.key}-{index:05d}"


def _audio_bytes(audio: Mapping[str, object]) -> bytes:
    data = audio.get("bytes")
    if data:
        return bytes(data)
    path = audio.get("path")
    if path:
        return Path(str(path)).read_bytes()
    raise ValueError("audio entry has neither bytes nor a path")


def _reference(spec: DatasetSpec, column: str, value: object) -> str:
    text = str(value or "")
    if column in spec.unbracketed_columns:
        text = text.replace("[", "").replace("]", "")
    return text


def clips_from_rows(
    spec: DatasetSpec, rows: Iterable[Mapping[str, object]]
) -> Iterator[Clip]:
    """Turn dataset rows (with undecoded audio) into clips, in order."""
    for index, row in enumerate(rows):
        source_id = row.get(spec.id_column) if spec.id_column else None
        yield Clip(
            clip_id=clip_id(spec, index),
            index=index,
            audio=_audio_bytes(row["audio"]),
            reference=_reference(spec, spec.text_column, row[spec.text_column]),
            source_id=None if source_id is None else str(source_id),
            extra_references={
                column: _reference(spec, column, row.get(column))
                for column in spec.extra_reference_columns
            },
        )


# The folder the heritage notebook saved the audio in. It holds test/ and
# train/. Only test/ is ever read here.
HERITAGE_AUDIO_ENV = "RAWI_HERITAGE_AUDIO"


class HeritageAudioError(ValueError):
    """The heritage test audio is missing or does not match the manifest."""


def _heritage_specs(limit: int | None) -> list[heritage_manifest.ClipSpec]:
    """The clips of the frozen heritage test manifest, in order."""
    if heritage_manifest.digest(heritage_manifest.TEST) != (
        heritage_manifest.frozen_digest()
    ):
        raise HeritageAudioError(
            "ml/heritage/test_manifest.jsonl differs from its frozen digest. "
            "The heritage test set must not change once made."
        )
    specs = heritage_manifest.clips(
        heritage_manifest.load_manifest(heritage_manifest.TEST)
    )
    return specs if limit is None else specs[:limit]


def heritage_files(
    limit: int | None = None,
) -> list[tuple[Path, heritage_manifest.ClipSpec]]:
    """The saved file of every heritage test clip, with its manifest entry.

    Raises HeritageAudioError when the folder is not named or a clip is
    missing. The command line calls this before any model is loaded, so GPU
    time is never spent on a set that cannot be scored in full.
    """
    root = os.environ.get(HERITAGE_AUDIO_ENV)
    if not root:
        raise HeritageAudioError(
            "the heritage test set needs the folder its audio was saved in. "
            f"Pass --heritage-audio, or set {HERITAGE_AUDIO_ENV}."
        )
    folder = Path(root) / heritage_manifest.TEST
    specs = _heritage_specs(limit)
    missing = [spec.filename for spec in specs if not (folder / spec.filename).exists()]
    if missing:
        raise HeritageAudioError(
            f"{len(missing)} of {len(specs)} heritage test clips are not in "
            f"{folder}, the first being {missing[0]}. Run the heritage "
            "notebook to the end first."
        )
    return [(folder / spec.filename, spec) for spec in specs]


def heritage_provider() -> str | None:
    """Which text to speech provider voiced the saved heritage test clips.

    None when no folder is named or the folder has no record. The dry run
    voices the set with test tones, under the provider name "fake".
    """
    root = os.environ.get(HERITAGE_AUDIO_ENV)
    if not root:
        return None
    return saved_provider(Path(root) / heritage_manifest.TEST)


def heritage_clips(limit: int | None = None) -> Iterator[Clip]:
    """Yield the heritage test clips: saved speech plus the sentence it voices."""
    for index, (path, spec) in enumerate(heritage_files(limit)):
        yield Clip(
            clip_id=spec.clip_id,
            index=index,
            audio=path.read_bytes(),
            reference=spec.text,
            source_id=spec.sentence_id,
        )


def clip_ids(spec: DatasetSpec, limit: int | None) -> list[str] | None:
    """The IDs a run will cover, when they are known without opening the data."""
    if spec.source == HERITAGE:
        return [clip.clip_id for clip in _heritage_specs(limit)]
    if spec.expected_clips is None:
        return None
    count = spec.expected_clips if limit is None else min(limit, spec.expected_clips)
    return [clip_id(spec, index) for index in range(count)]


def load_clips(spec: DatasetSpec, limit: int | None = None) -> Iterator[Clip]:
    """Yield the clips of a test set, the first `limit` of them if given."""
    if spec.source == SAMPLE:
        clips = sample_clips()
        yield from clips if limit is None else clips[:limit]
        return
    if spec.source == HERITAGE:
        yield from heritage_clips(limit)
        return
    # Imported here so tests and dry runs do not need the datasets library.
    from datasets import Audio, load_dataset

    streaming = limit is not None and limit <= STREAMING_LIMIT
    dataset = load_dataset(
        spec.repo,
        spec.config,
        split=spec.split,
        revision=spec.revision,
        streaming=streaming,
        token=os.environ.get("HF_TOKEN") or None,
    )
    # Keep the audio as the original file bytes. Decoding happens in audio.py,
    # the same way for every model.
    dataset = dataset.cast_column("audio", Audio(decode=False))
    if limit is not None:
        if streaming:
            dataset = dataset.take(limit)
        else:
            dataset = dataset.select(range(min(limit, len(dataset))))
    yield from clips_from_rows(spec, dataset)


# The built-in sample: six short synthetic clips with made up Emirati style
# references. It lets the whole pipeline run with no network, GPU or keys.
# (reference, transliteration reference, what the fake model "hears")
_SAMPLE_LINES: tuple[tuple[str, str, str], ...] = (
    (
        "من وين يايب هالناقة",
        "من وين يايب هالناقة",
        "من وين جايب هالناقة",
    ),
    (
        "السدو حرفة قديمة عند أهل الظفرة.",
        "السدو حرفة قديمة عند أهل الظفرة.",
        "السدو حرفة قديمة عند أهل الظفرة",
    ),
    (
        "بنسير مزاينة الإبل باجر",
        "بنسير مزاينة الإبل باجر",
        "بنسير مزاينة الابل بكرة",
    ),
    (
        "هذا ال[Business] مالي وايد زين",
        "هذا ال[بيزنس] مالي وايد زين",
        "هذا البيزنس مالي وايد زين",
    ),
    (
        "الصقار يدرب الطير كل يوم",
        "الصقار يدرب الطير كل يوم",
        "الصقر يدرب الطير كل يوم",
    ),
    (
        "حياكم الله على القهوة والتمر",
        "حياكم الله على القهوة والتمر",
        "حياكم الله على القهوة والتمر",
    ),
)


def _sample_samples(index: int) -> np.ndarray:
    """A quiet tone. Each sample clip has its own length, so it can be told apart."""
    length = TARGET_RATE // 2 + index * (TARGET_RATE // 10)
    time = np.arange(length, dtype=np.float32) / TARGET_RATE
    return (0.1 * np.sin(2 * np.pi * (220 + 40 * index) * time)).astype(np.float32)


def sample_clips() -> list[Clip]:
    rows = [
        {
            "audio": {"bytes": encode_wav(_sample_samples(index)), "path": None},
            "transcript": reference,
            "transliteration": transliteration,
        }
        for index, (reference, transliteration, _) in enumerate(_SAMPLE_LINES)
    ]
    return list(clips_from_rows(DATASETS["sample"], rows))


def sample_fake_outputs() -> dict[int, str]:
    """What the fake model answers for each sample clip, keyed by clip length."""
    return {
        len(_sample_samples(index)): heard
        for index, (_, _, heard) in enumerate(_SAMPLE_LINES)
    }
