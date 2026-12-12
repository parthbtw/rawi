"""The pause check and its gate."""

from __future__ import annotations

import numpy as np
import pytest

from rawi_train import pause_check
from rawi_train.config import SAMPLE_RATE
from rawi_train.data import Clip
from rawi_train.pause_check import LOUD, NO_SPEECH, QUIET

WORDS = "one two three four five six"


def _clip(number: int, seconds: float = 4.0, text: str = WORDS) -> Clip:
    time = np.arange(round(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    audio = (0.3 * np.sin(2 * np.pi * (150 + number) * time)).astype(np.float32)
    return Clip(f"mixat_train-{number:05d}", "mixat_train", audio, text)


def _check(quiet: float, loud: float, words: int) -> dict:
    return {
        QUIET: {"joined_wer": quiet, "clips": 40},
        LOUD: {"joined_wer": loud, "clips": 40},
        NO_SPEECH: {"words": words, "clips": 12},
    }


def test_the_speech_clips_are_the_first_forty_that_fit_in_id_order():
    fitting = [_clip(number) for number in range(100, 150)]
    others = [
        _clip(1, seconds=2.9),
        _clip(2, seconds=9.1),
        _clip(3, text="only four words here"),
    ]
    chosen = pause_check.speech_clips([*reversed(fitting), *others])
    assert [clip.id for clip in chosen] == [clip.id for clip in fitting[:40]]
    # The edges of the range are inside it.
    edge = [_clip(4, seconds=3.0), _clip(5, seconds=9.0), _clip(6, text="a b c d e")]
    assert len(pause_check.speech_clips(edge)) == 3


@pytest.mark.parametrize(
    ("group", "peak", "level"), [(QUIET, 0.1, 0.002), (LOUD, 0.7, 0.01)]
)
def test_speech_comes_after_a_twenty_second_wait_at_the_level_of_its_group(
    group, peak, level
):
    clip = _clip(7, seconds=5.0)
    made = pause_check.after_wait(clip, group, position=0)
    wait = 20 * SAMPLE_RATE
    assert made.text == clip.text and made.id == f"{group}:{clip.id}"
    assert len(made.audio) == wait + len(clip.audio)
    assert made.audio.dtype == np.float32
    assert abs(float(np.std(made.audio[:wait])) - level) < level / 20
    speech = made.audio[wait:]
    assert abs(float(np.max(np.abs(speech))) - peak) < 6 * level
    likeness = np.corrcoef(speech, clip.audio)[0, 1]
    assert likeness > 0.95


def test_the_twelve_clips_with_no_speech_are_silence_and_two_levels_of_noise():
    clips = pause_check.no_speech_clips()
    assert len(clips) == 12
    assert all(len(clip.audio) == 25 * SAMPLE_RATE for clip in clips)
    assert all(clip.text == "" for clip in clips)
    levels = [round(float(np.std(clip.audio)), 4) for clip in clips]
    assert levels == [0.0] * 4 + [0.002] * 4 + [0.01] * 4
    assert len({clip.id for clip in clips}) == 12
    # Two clips of the same level are not the same noise.
    assert not np.array_equal(clips[4].audio, clips[5].audio)


def test_the_clips_of_the_check_are_the_same_every_time():
    dev = [_clip(number) for number in range(45)]
    one, two = pause_check.build(dev), pause_check.build(list(reversed(dev)))
    assert [len(one[group]) for group in pause_check.GROUPS] == [40, 40, 12]
    for group in pause_check.GROUPS:
        for first, second in zip(one[group], two[group], strict=True):
            assert first.id == second.id
            assert np.array_equal(first.audio, second.audio)
    # The quiet and the loud group hold the same clips.
    assert [clip.text for clip in one[QUIET]] == [clip.text for clip in one[LOUD]]
    assert max(clip.duration for clip in one[QUIET]) <= 29.5


def test_words_on_clips_with_no_speech_are_counted_after_normalising():
    assert pause_check.words_written("") == 0
    assert pause_check.words_written(" . ! ") == 0
    assert pause_check.words_written("hello,  there.") == 2
    clips = pause_check.no_speech_clips()[:3]
    scored = pause_check.score(NO_SPEECH, clips, ["", "one two", "three."])
    assert scored == {"words": 3, "clips": 3}


def test_a_group_with_speech_is_scored_by_the_joined_wer():
    waw = "\N{ARABIC LETTER WAW}"
    clips = [_clip(1, text=f"alpha {waw} beta gamma"), _clip(2, text="one two")]
    outputs = [f"alpha {waw}beta gamma", "one three"]
    scored = pause_check.score(QUIET, clips, outputs)
    # The standalone "and" is joined on both sides, so only "three" is wrong.
    assert scored == {"joined_wer": 20.0, "clips": 2}


def test_the_gate_passes_a_checkpoint_at_the_limits():
    unchanged = _check(quiet=30.0, loud=20.0, words=0)
    verdict = pause_check.gate(_check(30.0, 20.0, 3), unchanged)
    assert verdict == {
        "passed": True,
        "limits": {NO_SPEECH: 3, QUIET: 30.0, LOUD: 20.0},
        "failed": [],
    }
    assert pause_check.passed({"gate": verdict})


@pytest.mark.parametrize(
    ("check", "failed"),
    [
        (_check(30.01, 20.0, 0), [QUIET]),
        (_check(30.0, 20.01, 0), [LOUD]),
        (_check(30.0, 20.0, 4), [NO_SPEECH]),
        (_check(99.0, 99.0, 99), [QUIET, LOUD, NO_SPEECH]),
    ],
)
def test_the_gate_fails_a_checkpoint_past_any_one_limit(check, failed):
    verdict = pause_check.gate(check, _check(quiet=30.0, loud=20.0, words=0))
    assert verdict["passed"] is False
    assert verdict["failed"] == failed
    assert not pause_check.passed({"gate": verdict})


def test_a_checkpoint_may_write_as_many_words_as_the_unchanged_model():
    unchanged = _check(quiet=30.0, loud=20.0, words=9)
    assert pause_check.gate(_check(30.0, 20.0, 9), unchanged)["passed"]
    assert not pause_check.gate(_check(30.0, 20.0, 10), unchanged)["passed"]
    assert pause_check.limits(unchanged)[NO_SPEECH] == 9


def test_nothing_passes_without_a_check_of_the_unchanged_model():
    for check, unchanged in (
        (_check(0.0, 0.0, 0), None),
        (None, _check(30.0, 20.0, 0)),
    ):
        verdict = pause_check.gate(check, unchanged)
        assert verdict["passed"] is False
        assert verdict["failed"] == [pause_check.NOT_MEASURED]
    # A record with no verdict, such as one made before the gate, did not pass.
    assert not pause_check.passed({"step": 800})
    assert not pause_check.passed(None)
    assert not pause_check.passed({"gate": {"passed": "yes"}})


def test_the_check_transcribes_every_group_and_saves_what_was_written(tmp_path):
    class Model:
        training = True

        def eval(self):
            self.training = False

        def train(self, mode=True):
            self.training = mode

    class Fake:
        model = Model()

        def transcribe(self, audio, max_new_tokens=0):
            # Writes the reference for loud clips and a stray word otherwise.
            return ["stray" if np.max(np.abs(clip)) < 0.5 else WORDS for clip in audio]

    dev = [_clip(number) for number in range(3)]
    clips = pause_check.build(dev)
    scores = pause_check.run(Fake(), clips, batch_size=5, outputs_dir=tmp_path)
    assert scores == {
        QUIET: {"joined_wer": 100.0, "clips": 3},
        LOUD: {"joined_wer": 0.0, "clips": 3},
        NO_SPEECH: {"words": 12, "clips": 12},
    }
    assert Fake.model.training is True
    written = (tmp_path / "pause_no_speech.jsonl").read_text(encoding="utf-8")
    assert written.count("stray") == 12
    assert (tmp_path / "pause_quiet_after_wait.jsonl").is_file()
    assert (tmp_path / "pause_loud_after_wait.jsonl").is_file()
    shown = pause_check.shown(scores)
    assert "100.0" in shown and "12" in shown


def test_the_limits_in_the_code_are_the_ones_in_the_selection_document():
    from pathlib import Path

    document = Path(__file__).parents[1] / "SELECTION.md"
    text = " ".join(document.read_text(encoding="utf-8").split())
    assert pause_check.RULE in text
    assert "12 December 2026: the pause gate" in text
    for detail in (
        "first 40 clips of the Mixat dev slice",
        "3 to 9 seconds long and have at least 5 words",
        "loudest sample is 0.1",
        "loudest sample is 0.7",
        "wait of 20 seconds",
        "standard deviation of 0.002",
        "standard deviation 0.01",
        "12 clips of 25 seconds",
        "seed 20261212",
    ):
        assert detail in text, detail
    assert pause_check.WORD_LIMIT == 3
    assert pause_check.SPEECH_CLIPS == 40 and pause_check.WAIT_SECONDS == 20.0
    assert (pause_check.MIN_SECONDS, pause_check.MAX_SECONDS) == (3.0, 9.0)
    assert pause_check.MIN_WORDS == 5 and pause_check.SEED == 20261212
    assert pause_check.LEVELS == {QUIET: (0.1, 0.002), LOUD: (0.7, 0.01)}
    assert pause_check.NO_SPEECH_SECONDS == 25.0
