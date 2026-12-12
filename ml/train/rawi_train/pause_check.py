"""The pause check: does a checkpoint stay quiet when nobody speaks?

It runs at every dev pass, beside the dev scores. Its audio is made from the
held out Mixat dev slice and from computer made silence and noise, so no
test split is involved. It has three groups of clips:

- `quiet_after_wait`: 40 dev clips, each played quietly after a 20 second
  wait of faint noise.
- `loud_after_wait`: the same 40 clips, each played loudly after a 20 second
  wait of stronger noise.
- `no_speech`: 12 clips of 25 seconds with no speech at all.

The gate, adopted on 12 December 2026, is in ml/train/SELECTION.md. A
checkpoint that fails it is not a candidate for the selection rule.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path

import numpy as np

from rawi_eval import normalise, wer
from rawi_train.adapters import Adapter
from rawi_train.config import SAMPLE_RATE
from rawi_train.data import Clip
from rawi_train.evaluate import MAX_NEW_TOKENS, output_path, transcribe_clips
from rawi_train.selection import JOINED_WER, METRIC_VERSION

QUIET, LOUD, NO_SPEECH = "quiet_after_wait", "loud_after_wait", "no_speech"
GROUPS = (QUIET, LOUD, NO_SPEECH)
# The record of a dev pass keeps the check and its verdict under these names.
CHECK, GATE = "pause_check", "gate"
SEED = 20261212

# The speech clips: the first 40 clips of the Mixat dev slice, in the order
# of their ids, that are 3 to 9 seconds long and have at least 5 words.
SPEECH_CLIPS = 40
MIN_SECONDS, MAX_SECONDS = 3.0, 9.0
MIN_WORDS = 5
WAIT_SECONDS = 20.0
# Per group: the loudest sample of the speech, and the standard deviation of
# the white noise that runs under the wait and the speech (full scale is 1.0).
LEVELS = {QUIET: (0.1, 0.002), LOUD: (0.7, 0.01)}

# The 12 clips with no speech: 4 of digital silence, 4 of faint white noise
# and 4 of stronger white noise.
NO_SPEECH_SECONDS = 25.0
NO_SPEECH_NOISE = (0.0,) * 4 + (0.002,) * 4 + (0.01,) * 4

# The gate. A checkpoint may write this many words on the 12 clips with no
# speech, or as many as the unchanged model writes there if that is more.
WORD_LIMIT = 3
WORDS = "words"
RULE = (
    "A checkpoint is a candidate only if it passes all three limits of the "
    "pause gate. On the 12 clips with no speech it writes at most 3 words in "
    "total, or as many as the unchanged model if that is more. Its joined "
    "WER on the 40 quiet clips after a wait is not higher than the unchanged "
    "model's on the same clips. Its joined WER on the 40 loud clips after a "
    "wait is not higher than the unchanged model's. Among the candidates the "
    "selection rule alone picks the winner."
)
NOT_MEASURED = "the unchanged model was not measured in this run"

PauseScores = dict[str, dict[str, float]]


def speech_clips(dev_clips: Sequence[Clip]) -> list[Clip]:
    """The dev clips the two groups with speech are made from."""
    fitting = [
        clip
        for clip in dev_clips
        if MIN_SECONDS <= clip.duration <= MAX_SECONDS
        and len(clip.text.split()) >= MIN_WORDS
    ]
    return sorted(fitting, key=lambda clip: clip.id)[:SPEECH_CLIPS]


def _white_noise(group: str, position: int, length: int, level: float) -> np.ndarray:
    if level <= 0.0:
        return np.zeros(length, dtype=np.float64)
    rng = np.random.default_rng([SEED, GROUPS.index(group), position])
    return rng.standard_normal(length) * level


def after_wait(clip: Clip, group: str, position: int) -> Clip:
    """`clip` at the level of `group`, after a wait with noise and no speech."""
    peak, level = LEVELS[group]
    speech = clip.audio.astype(np.float64)
    loudest = float(np.max(np.abs(speech))) if len(speech) else 0.0
    if loudest > 0.0:
        speech = speech * (peak / loudest)
    wait = round(WAIT_SECONDS * SAMPLE_RATE)
    audio = np.zeros(wait + len(speech), dtype=np.float64)
    audio[wait:] = speech
    audio += _white_noise(group, position, len(audio), level)
    return Clip(
        f"{group}:{clip.id}",
        clip.source,
        np.clip(audio, -1.0, 1.0).astype(np.float32),
        clip.text,
    )


def no_speech_clips() -> list[Clip]:
    """The 12 clips with no speech. Their transcript is empty."""
    length = round(NO_SPEECH_SECONDS * SAMPLE_RATE)
    return [
        Clip(
            f"{NO_SPEECH}:{position:02d}",
            NO_SPEECH,
            _white_noise(NO_SPEECH, position, length, level).astype(np.float32),
            text="",
        )
        for position, level in enumerate(NO_SPEECH_NOISE)
    ]


def build(dev_clips: Sequence[Clip]) -> dict[str, list[Clip]]:
    """The clips of the check, made from the Mixat dev slice."""
    chosen = speech_clips(dev_clips)
    return {
        QUIET: [after_wait(clip, QUIET, at) for at, clip in enumerate(chosen)],
        LOUD: [after_wait(clip, LOUD, at) for at, clip in enumerate(chosen)],
        NO_SPEECH: no_speech_clips(),
    }


def words_written(text: str) -> int:
    """How many words a transcript holds once it is normalised."""
    return len(normalise(text).split())


def score(group: str, clips: Sequence[Clip], outputs: Sequence[str]) -> dict:
    """The number the gate reads for one group."""
    if group == NO_SPEECH:
        written = sum(words_written(text) for text in outputs)
        return {WORDS: written, "clips": len(clips)}
    references = [clip.text for clip in clips]
    rate = wer(references, outputs, metric_version=METRIC_VERSION).rate if clips else 0
    return {JOINED_WER: round(100 * (rate or 0.0), 2), "clips": len(clips)}


def run(
    adapter: Adapter,
    clips: Mapping[str, Sequence[Clip]],
    batch_size: int,
    outputs_dir: Path | None = None,
    max_new_tokens: int = MAX_NEW_TOKENS,
) -> PauseScores:
    """Transcribe the clips of the check and score each group."""
    was_training = adapter.model.training
    adapter.model.eval()
    scores: PauseScores = {}
    for group in GROUPS:
        group_clips = clips[group]
        outputs = transcribe_clips(adapter, group_clips, batch_size, max_new_tokens)
        scores[group] = score(group, group_clips, outputs)
        if outputs_dir is not None:
            outputs_dir.mkdir(parents=True, exist_ok=True)
            lines = [
                json.dumps(
                    {"id": clip.id, "reference": clip.text, "output": output},
                    ensure_ascii=False,
                )
                for clip, output in zip(group_clips, outputs, strict=True)
            ]
            output_path(outputs_dir, f"pause_{group}").write_text(
                "".join(line + "\n" for line in lines), encoding="utf-8"
            )
    adapter.model.train(was_training)
    return scores


def limits(
    unchanged: Mapping[str, Mapping[str, float]], word_limit: int = WORD_LIMIT
) -> dict[str, float]:
    """What a checkpoint may reach, given the unchanged model's own numbers."""
    return {
        NO_SPEECH: max(word_limit, int(unchanged[NO_SPEECH][WORDS])),
        QUIET: float(unchanged[QUIET][JOINED_WER]),
        LOUD: float(unchanged[LOUD][JOINED_WER]),
    }


def gate(
    check: Mapping[str, Mapping[str, float]] | None,
    unchanged: Mapping[str, Mapping[str, float]] | None,
    word_limit: int = WORD_LIMIT,
) -> dict[str, object]:
    """Whether a checkpoint may be a candidate, and what it failed if not.

    `unchanged` is the pause check of the base model before training, taken
    at step 0 of the same run. Without it, or without a check of the
    checkpoint itself, nothing can pass. `word_limit` is the limit of the
    rule. Only dry runs with tiny random models, which write noise, pass
    another one.
    """
    if check is None or unchanged is None:
        return {"passed": False, "limits": None, "failed": [NOT_MEASURED]}
    allowed = limits(unchanged, word_limit)
    reached = {
        NO_SPEECH: int(check[NO_SPEECH][WORDS]),
        QUIET: float(check[QUIET][JOINED_WER]),
        LOUD: float(check[LOUD][JOINED_WER]),
    }
    failed = [group for group in GROUPS if reached[group] > allowed[group]]
    return {"passed": not failed, "limits": allowed, "failed": failed}


def passed(record: Mapping[str, object] | None) -> bool:
    """Whether the record of a dev pass says its checkpoint passed the gate."""
    verdict = (record or {}).get(GATE)
    return isinstance(verdict, Mapping) and verdict.get("passed") is True


def shown(check: Mapping[str, Mapping[str, float]]) -> str:
    """One line with the three numbers of a pause check."""
    return (
        f"quiet after a wait WER {check[QUIET][JOINED_WER]}, "
        f"loud after a wait WER {check[LOUD][JOINED_WER]}, "
        f"words on the clips with no speech {check[NO_SPEECH][WORDS]}"
    )
