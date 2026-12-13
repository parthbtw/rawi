"""Dev scoring: WER and CER per dev slice, on dev clips only."""

from __future__ import annotations

import json

import numpy as np

from rawi_train.data import Clip
from rawi_train.evaluate import evaluate_dev, transcribe_clips


class _Model:
    def __init__(self):
        self.training = True
        self.modes = []

    def eval(self):
        self.training = False
        self.modes.append("eval")

    def train(self, mode=True):
        self.training = mode
        self.modes.append("train" if mode else "eval")


class _Echo:
    """Stands in for a model: it answers each clip by a text keyed on its length."""

    def __init__(self, answers):
        self.answers = answers
        self.model = _Model()
        self.batches = []
        self.max_new_tokens = []

    def transcribe(self, audio, max_new_tokens=256):
        self.batches.append([len(clip) for clip in audio])
        self.max_new_tokens.append(max_new_tokens)
        return [self.answers[len(clip)] for clip in audio]


def _clip(index, length, text):
    return Clip(f"x-{index:05d}", "x", np.zeros(length, dtype=np.float32), text)


def test_scores_are_percentages_per_slice_and_outputs_are_saved(tmp_path):
    good = [_clip(0, 300, "one two three four"), _clip(1, 100, "five six")]
    bad = [_clip(2, 200, "one two three four")]
    answers = {300: "one two three four", 100: "five six", 200: "one two nine four ten"}
    adapter = _Echo(answers)

    scores = evaluate_dev(
        adapter, {"good": good, "bad": bad}, batch_size=1, outputs_dir=tmp_path
    )

    assert scores["good"] == {
        "wer": 0.0,
        "cer": 0.0,
        "joined_wer": 0.0,
        "joined_cer": 0.0,
        "clips": 2,
        "insertions": 0,
        "deletions": 0,
        "substitutions": 0,
    }
    assert scores["bad"]["wer"] == 50.0
    assert scores["bad"]["insertions"] == 1 and scores["bad"]["substitutions"] == 1
    lines = (tmp_path / "bad.jsonl").read_text(encoding="utf-8").splitlines()
    assert json.loads(lines[0]) == {
        "id": "x-00002",
        "reference": "one two three four",
        "output": "one two nine four ten",
    }
    # The model is scored in eval mode and handed back in training mode.
    assert adapter.model.modes == ["eval", "train"]
    assert adapter.model.training is True


def test_clips_are_transcribed_shortest_first_and_answers_keep_their_order():
    clips = [_clip(0, 300, ""), _clip(1, 100, ""), _clip(2, 200, "")]
    adapter = _Echo({300: "long", 100: "short", 200: "middle"})
    assert transcribe_clips(adapter, clips, batch_size=2, max_new_tokens=7) == [
        "long",
        "short",
        "middle",
    ]
    assert adapter.batches == [[100, 200], [300]]
    assert adapter.max_new_tokens == [7, 7]
