"""The synthetic heritage training clips: an optional third training source.

The heritage training set is 174 sentences rich in Al Dhafra heritage terms,
each voiced by three text to speech voices from other Gulf countries (see
ml/heritage/README.md). It is synthetic and was not checked by a native
speaker. A run trains on it only with `--heritage on`.

The audio is read from the folder the heritage notebook saved on Google
Drive. Nothing in that folder is trusted. A clip is accepted only when

- the folder says it was voiced by Azure Speech, so the tones of a dry run
  can never be trained on as speech,
- its sentence id, voice and text are the ones committed in
  ml/heritage/train_manifest.jsonl,
- its file has the SHA-256 the index recorded when it was saved,
- the lock in `rawi_train/guard.py` lets it through: its sentence id, its
  sentence and its voice are not of the other heritage set, the one in the
  two UAE voices that models are scored on. That set is never trained on
  and never read as audio here.

A fixed part of the training sentences, with all three voices of each, is
held out as the heritage dev slice. Every run reports it. Inside a run
nothing reads it. Between runs two things read it: the heritage gate here
(`gate`), which a kept checkpoint must pass to be a candidate, and the near
tie rule (`rawi_train/selection.py`). The pause gate never reads it.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from rawi_eval import (
    GlossaryTerm,
    cer,
    heritage_term_accuracy,
    heritage_terms,
    load_glossary,
    wer,
)
from rawi_train import dev_split, guard
from rawi_train.adapters import Adapter
from rawi_train.audio import decode_audio
from rawi_train.config import REPO_ROOT, SAMPLE_RATE
from rawi_train.data import Clip, sample_clips, save_store, usable
from rawi_train.selection import (
    HERITAGE_CLIPS,
    HERITAGE_DEV,
    METRIC_VERSION,
    TERMS_MATCHED,
    TERMS_TOTAL,
)

SOURCE = "heritage_train"
LABEL = "Heritage training set (synthetic)"
HERITAGE_DIR = REPO_ROOT / "ml" / "heritage"
MANIFEST = HERITAGE_DIR / "train_manifest.jsonl"
LOCKED_MANIFEST = guard.HERITAGE_TEST_MANIFEST
GLOSSARY = REPO_ROOT / "packages" / "glossary" / "glossary.json"
DEV_LIST = dev_split.LISTS / f"{SOURCE}.dev.txt"

INDEX = "index.jsonl"
PROVIDER = "provider.json"
# The only provider whose clips are speech. A dry run of the heritage
# notebook writes "fake", and its clips are test tones.
VOICED_BY = "azure"

# The dev slice: this many whole sentences, drawn once with this seed. The
# ids are committed in `DEV_LIST`, so a later change of the glossary cannot
# move a sentence between training and dev.
DEV_SEED = 20261212
DEV_SENTENCES = 30

# Where a dev pass records the heritage dev numbers, beside the dev scores.
REPORT = HERITAGE_DEV
# The heritage gate, adopted on 13 December 2026. See ml/train/SELECTION.md.
GATE = "heritage_gate"
GATE_RULE = (
    "A checkpoint is a candidate only if it writes at least as many "
    "distinctive heritage terms correctly on the heritage dev slice as the "
    "unchanged model. A checkpoint must pass the pause gate and the heritage "
    "gate. Among those that pass both, the selection score alone picks the "
    "winner. The near tie rule stays as it is."
)
# Why a checkpoint is not a candidate, as the selection table shows it.
NOT_MEASURED = "no heritage dev numbers"
UNCHANGED_NOT_MEASURED = "no heritage dev numbers of the unchanged model"
OTHER_CLIPS = "heritage dev numbers not taken on the unchanged model's clips"
FEWER_TERMS = "fewer heritage terms than the unchanged model"
_PREPARE_REPORT = "prepare.json"
# Dry runs and tests: how many sentences get made up clips, and how many of
# those are dev sentences.
_SAMPLE_SENTENCES = 6
_SAMPLE_DEV = 2

HeritageScores = dict[str, float | int]


class HeritageFolderError(RuntimeError):
    """Raised when the heritage folder is not the training set it must be."""


@dataclass(frozen=True)
class Sentence:
    id: str
    text: str
    voices: tuple[str, ...]


def read_manifest(path: Path) -> dict[str, Sentence]:
    """The sentences of one committed manifest, by id, in file order."""
    sentences: dict[str, Sentence] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row["id"] in sentences:
            raise HeritageFolderError(f"{path.name} lists {row['id']} twice.")
        sentences[row["id"]] = Sentence(row["id"], row["text"], tuple(row["voices"]))
    return sentences


def clip_name(sentence_id: str, voice: str) -> str:
    """The id of one sentence spoken by one voice."""
    return f"{sentence_id}__{voice}"


def sentence_of(clip_id: str) -> str:
    return clip_id.split("__", 1)[0]


def scored_terms(glossary: Path = GLOSSARY) -> list[GlossaryTerm]:
    """The glossary terms the heritage score counts under the rule's metric."""
    return heritage_terms(load_glossary(glossary), METRIC_VERSION)


def terms_in(text: str, terms: Sequence[GlossaryTerm]) -> set[str]:
    """The ids of the terms a sentence holds, found the way they are scored."""
    return set(heritage_term_accuracy([text], [text], terms).per_term)


def choose_dev(
    sentences: Mapping[str, Sentence],
    terms: Sequence[GlossaryTerm],
    count: int = DEV_SENTENCES,
    seed: int = DEV_SEED,
) -> list[str]:
    """Pick `count` dev sentences without taking any term out of training.

    Sentences are ranked by a hash of the seed and their id. Going down that
    ranking, a sentence becomes a dev sentence only if every term in it is
    also in a sentence that stays in training. So the dev slice measures
    terms the model was shown, in sentences it was not.
    """
    held = {key: terms_in(sentence.text, terms) for key, sentence in sentences.items()}
    left: dict[str, int] = {}
    for found in held.values():
        for term in found:
            left[term] = left.get(term, 0) + 1
    ranked = sorted(
        sentences,
        key=lambda key: hashlib.sha256(f"{seed}:{key}".encode()).hexdigest(),
    )
    chosen: list[str] = []
    for key in ranked:
        if len(chosen) == count:
            break
        if all(left[term] > 1 for term in held[key]):
            chosen.append(key)
            for term in held[key]:
                left[term] -= 1
    if len(chosen) < count:
        raise ValueError(
            f"Only {len(chosen)} sentences can be held out without taking a "
            f"term out of training, {count} are needed."
        )
    return sorted(chosen)


def read_dev_ids(path: Path = DEV_LIST) -> list[str]:
    text = path.read_text(encoding="utf-8")
    return [line.strip() for line in text.splitlines() if line.strip()]


def _read_index(folder: Path) -> dict[str, dict[str, object]]:
    """The rows of the folder's index by clip id. A later row wins."""
    path = folder / INDEX
    if not path.is_file():
        raise HeritageFolderError(
            f"{path} is missing. Run ml/notebooks/heritage.ipynb first, which "
            "saves the heritage training clips to Google Drive."
        )
    rows: dict[str, dict[str, object]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            rows[str(row.get("clip_id"))] = row
    return rows


def _check_provider(folder: Path) -> None:
    path = folder / PROVIDER
    try:
        saved = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        saved = None
    name = saved.get("provider") if isinstance(saved, dict) else None
    if name != VOICED_BY:
        raise HeritageFolderError(
            f"{folder} does not say it was voiced by {VOICED_BY} "
            f"({PROVIDER} says {name!r}). Only real speech is trained on."
        )


def expected_clips(sentences: Mapping[str, Sentence]) -> dict[str, tuple[str, str]]:
    """Every clip the manifest asks for: its id with its sentence id and voice."""
    return {
        clip_name(sentence.id, voice): (sentence.id, voice)
        for sentence in sentences.values()
        for voice in sentence.voices
    }


def check_index(
    rows: Mapping[str, Mapping[str, object]],
    sentences: Mapping[str, Sentence],
    locked_manifest: Path = LOCKED_MANIFEST,
) -> None:
    """Raise unless the index lists exactly the clips of the training manifest."""
    locked = guard.heritage_test_set(locked_manifest)
    expected = expected_clips(sentences)
    for clip_id, row in rows.items():
        sentence_id, voice = str(row.get("sentence_id")), str(row.get("voice"))
        text = str(row.get("text") or "")
        guard.check_heritage_clip(locked, clip_id, sentence_id, voice, text)
        if expected.get(clip_id) != (sentence_id, voice):
            raise HeritageFolderError(
                f"{clip_id} is not a clip of ml/heritage/train_manifest.jsonl."
            )
        if text != sentences[sentence_id].text:
            raise HeritageFolderError(
                f"{clip_id} was voiced from another text than the manifest "
                "holds now. Run ml/notebooks/heritage.ipynb again."
            )
        if row.get("provider") != VOICED_BY or row.get("synthetic") is not True:
            raise HeritageFolderError(
                f"{clip_id} is not recorded as synthetic speech by {VOICED_BY}."
            )
    missing = sorted(set(expected) - set(rows))
    if missing:
        raise HeritageFolderError(
            f"{len(missing)} of {len(expected)} heritage training clips are not "
            f"in the index, for example {missing[:3]}. Run "
            "ml/notebooks/heritage.ipynb again to voice what is missing."
        )


def load_clips(
    folder: Path,
    *,
    manifest: Path = MANIFEST,
    locked_manifest: Path = LOCKED_MANIFEST,
) -> list[Clip]:
    """Every heritage training clip, checked and decoded, in manifest order."""
    _check_provider(folder)
    sentences = read_manifest(manifest)
    rows = _read_index(folder)
    check_index(rows, sentences, locked_manifest)
    clips = []
    for clip_id, (sentence_id, _voice) in expected_clips(sentences).items():
        row = rows[clip_id]
        path = folder / f"{clip_id}.wav"
        if not path.is_file():
            raise HeritageFolderError(f"{path} is in the index and not in the folder.")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != row.get("sha256"):
            raise HeritageFolderError(
                f"{path.name} is not the file the index recorded. Run "
                "ml/notebooks/heritage.ipynb again."
            )
        audio = decode_audio(data)
        text = sentences[sentence_id].text
        if not usable(len(audio) / SAMPLE_RATE, text):
            raise HeritageFolderError(f"{path.name} is too short or too long to use.")
        clips.append(Clip(id=clip_id, source=SOURCE, audio=audio, text=text))
    return clips


def partition(
    clips: Sequence[Clip], dev_ids: Collection[str], known: Collection[str]
) -> tuple[list[Clip], list[Clip]]:
    """Split clips by sentence: every voice of a dev sentence is a dev clip."""
    unknown = sorted(set(dev_ids) - set(known))
    if unknown:
        raise HeritageFolderError(
            f"The heritage dev list names sentences the manifest does not hold: "
            f"{unknown[:3]}."
        )
    wanted = set(dev_ids)
    train = [clip for clip in clips if sentence_of(clip.id) not in wanted]
    dev = [clip for clip in clips if sentence_of(clip.id) in wanted]
    return train, dev


def sample(manifest: Path = MANIFEST) -> tuple[list[Clip], list[str], list[str]]:
    """Made up audio for the first sentences of the manifest, for dry runs.

    The texts and ids are the committed ones, so the dry run counts real
    terms. The audio is tones and noise, never speech.
    """
    sentences = list(read_manifest(manifest).values())[:_SAMPLE_SENTENCES]
    names = [
        (sentence, clip_name(sentence.id, voice))
        for sentence in sentences
        for voice in sentence.voices
    ]
    tones = sample_clips(len(names), seed=len(SOURCE))
    clips = [
        Clip(id=name, source=SOURCE, audio=tone.audio, text=sentence.text)
        for (sentence, name), tone in zip(names, tones, strict=True)
    ]
    ids = [sentence.id for sentence in sentences]
    return clips, ids, dev_split.choose_dev(ids, _SAMPLE_DEV, DEV_SEED)


def _never(text: str) -> bool:
    return False


def _hours(clips: Sequence[Clip]) -> float:
    return round(sum(clip.duration for clip in clips) / 3600, 3)


def prepare(
    stores_dir: Path,
    folder: Path | None,
    *,
    sample_run: bool = False,
    too_long: Callable[[str], bool] = _never,
    manifest: Path = MANIFEST,
    locked_manifest: Path = LOCKED_MANIFEST,
    dev_list: Path = DEV_LIST,
) -> dict[str, object]:
    """Build the heritage train and dev stores. Returns the counts.

    The stores are reused when the manifest, the dev list and the index of
    the folder are what they were when the stores were built.
    """
    from rawi_train.prepare import store_path

    if sample_run:
        clips, known, dev_ids = sample(manifest)
        marks: object = "sample"
    else:
        if folder is None:
            raise ValueError("The heritage training set needs its folder.")
        _check_provider(folder)
        rows = _read_index(folder)
        known = list(read_manifest(manifest))
        dev_ids = read_dev_ids(dev_list)
        marks = sorted((key, str(row.get("sha256"))) for key, row in rows.items())
    text = json.dumps(
        [manifest.read_text(encoding="utf-8"), sorted(dev_ids), marks],
        ensure_ascii=False,
    )
    lists_hash = hashlib.sha256(text.encode()).hexdigest()[:16]
    report_path = stores_dir / SOURCE / _PREPARE_REPORT
    if report_path.is_file():
        saved = json.loads(report_path.read_text(encoding="utf-8"))
        if saved.get("lists_hash") == lists_hash and saved.get("sample") == sample_run:
            return {**saved, "reused": True}
    if not sample_run:
        assert folder is not None
        clips = load_clips(folder, manifest=manifest, locked_manifest=locked_manifest)
    train, dev = partition(clips, dev_ids, known)
    kept = [clip for clip in train if not too_long(clip.text)]
    save_store(store_path(stores_dir, SOURCE, "train"), kept)
    save_store(store_path(stores_dir, SOURCE, "dev"), dev)
    report = {
        "source": SOURCE,
        "sample": sample_run,
        "lists_hash": lists_hash,
        "clips": len(clips),
        "train": len(kept),
        "dev": len(dev),
        "dev_sentences": len(set(dev_ids)),
        "too_long": len(train) - len(kept),
        "train_hours": _hours(kept),
        "dev_hours": _hours(dev),
    }
    # Written last, so a store cut off half way is built again.
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return {**report, "reused": False}


def _percent(rate: float | None) -> float:
    return round(100 * (rate or 0.0), 2)


def score(
    references: Sequence[str], outputs: Sequence[str], terms: Sequence[GlossaryTerm]
) -> HeritageScores:
    """The heritage dev numbers of one set of transcripts."""
    version = METRIC_VERSION
    found = heritage_term_accuracy(references, outputs, terms)
    return {
        "wer": _percent(wer(references, outputs).rate),
        "cer": _percent(cer(references, outputs).rate),
        "joined_wer": _percent(wer(references, outputs, metric_version=version).rate),
        "joined_cer": _percent(cer(references, outputs, metric_version=version).rate),
        TERMS_MATCHED: found.matched,
        TERMS_TOTAL: found.total,
        HERITAGE_CLIPS: len(references),
    }


def run(
    adapter: Adapter,
    clips: Sequence[Clip],
    terms: Sequence[GlossaryTerm],
    batch_size: int,
    outputs_dir: Path | None = None,
    max_new_tokens: int | None = None,
) -> HeritageScores:
    """Transcribe the heritage dev clips and score them. A report, no more."""
    from rawi_train.evaluate import MAX_NEW_TOKENS, transcribe_clips

    was_training = adapter.model.training
    adapter.model.eval()
    clips = list(clips)
    outputs = transcribe_clips(
        adapter, clips, batch_size, max_new_tokens or MAX_NEW_TOKENS
    )
    adapter.model.train(was_training)
    references = [clip.text for clip in clips]
    if outputs_dir is not None:
        outputs_dir.mkdir(parents=True, exist_ok=True)
        lines = [
            json.dumps(
                {"id": clip.id, "reference": clip.text, "output": output},
                ensure_ascii=False,
            )
            for clip, output in zip(clips, outputs, strict=True)
        ]
        (outputs_dir / f"{REPORT}.jsonl").write_text(
            "".join(line + "\n" for line in lines), encoding="utf-8"
        )
    return score(references, outputs, terms)


def gate(
    report: Mapping[str, object] | None, unchanged: Mapping[str, object] | None
) -> dict[str, object]:
    """Whether a checkpoint may be a candidate by its heritage dev terms.

    `report` is the heritage dev record of the checkpoint. `unchanged` is the
    record of the base model before training, taken at step 0 of the same
    run. The checkpoint passes when it wrote at least as many distinctive
    terms correctly as the unchanged model did, on the same clips. Without
    either record nothing can pass.
    """
    verdict: dict[str, object] = {"passed": False, "limit": None, "reached": None}
    if not report:
        return {**verdict, "failed": [NOT_MEASURED]}
    reached = int(report[TERMS_MATCHED])  # type: ignore[call-overload]
    if not unchanged:
        return {**verdict, "reached": reached, "failed": [UNCHANGED_NOT_MEASURED]}
    limit = int(unchanged[TERMS_MATCHED])  # type: ignore[call-overload]
    same_clips = all(
        int(report[name]) == int(unchanged[name])  # type: ignore[call-overload]
        for name in (TERMS_TOTAL, HERITAGE_CLIPS)
    )
    if not same_clips:
        failed = [OTHER_CLIPS]
    else:
        failed = [FEWER_TERMS] if reached < limit else []
    return {"passed": not failed, "limit": limit, "reached": reached, "failed": failed}


def passed(record: Mapping[str, object] | None) -> bool:
    """Whether the record of a dev pass says its checkpoint passed the gate."""
    verdict = (record or {}).get(GATE)
    return isinstance(verdict, Mapping) and verdict.get("passed") is True


def shown(scores: Mapping[str, float | int]) -> str:
    """One line for the training log."""
    return (
        f"WER {scores['joined_wer']} (plain {scores['wer']}) "
        f"CER {scores['joined_cer']}, "
        f"{scores[TERMS_MATCHED]} of {scores[TERMS_TOTAL]} distinctive terms"
    )
