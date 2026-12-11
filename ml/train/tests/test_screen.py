"""The screen that finds clips with more speech than their transcript."""

from __future__ import annotations

import json
import re

import pytest

from rawi_train import screen
from rawi_train.data import sample_clips


class _EchoAdapter:
    """Writes each transcript back, plus extra words for chosen clips."""

    class _Model:
        def eval(self):
            return self

    def __init__(self, clips, extra):
        self.model = self._Model()
        self.texts = {id(clip.audio): clip.text for clip in clips}
        self.extra = {id(clip.audio): extra.get(clip.id, "") for clip in clips}
        self.calls = 0

    def transcribe(self, audio):
        self.calls += len(audio)
        return [f"{self.texts[id(a)]} {self.extra[id(a)]}".strip() for a in audio]


@pytest.mark.parametrize(
    ("reference_words", "insertions", "flagged"),
    [
        (10, 3, False),
        (10, 4, True),
        (16, 4, True),
        (17, 4, False),
        (40, 9, False),
        (40, 10, True),
        (1, 40, True),
        (0, 4, True),
    ],
)
def test_the_rule_needs_enough_extra_words_in_number_and_in_share(
    reference_words, insertions, flagged
):
    assert screen.has_extra_speech(reference_words, insertions) is flagged


def test_a_clip_is_flagged_when_the_screener_hears_words_the_transcript_lacks():
    clip = sample_clips(1)[0]
    same = screen.screen_clip(clip, clip.text)
    assert (same.insertions, same.deletions, same.substitutions) == (0, 0, 0)
    assert same.extra_speech is False
    longer = screen.screen_clip(clip, f"{clip.text} one two three four five")
    assert longer.insertions == 5
    assert longer.extra_speech is True
    assert longer.reference_words == len(clip.text.split())


def test_screening_writes_one_line_per_clip_and_carries_on_where_it_stopped(tmp_path):
    clips = sample_clips(5)
    extra = {clips[1].id: "a b c d e f"}
    output = tmp_path / "screen" / "rows.jsonl"

    first = _EchoAdapter(clips, extra)
    assert screen.screen_clips(first, [*clips[:3], None], output, batch_size=2) == 3
    second = _EchoAdapter(clips, extra)
    assert screen.screen_clips(second, clips, output, batch_size=2) == 2
    assert second.calls == 2

    rows = [json.loads(line) for line in output.read_text().splitlines()]
    assert [row["id"] for row in rows] == [clip.id for clip in clips]
    flagged = [
        row["id"]
        for row in rows
        if screen.has_extra_speech(row["reference_words"], row["insertions"])
    ]
    assert flagged == [clips[1].id]


def test_the_screener_is_an_unchanged_model_pinned_to_a_revision():
    assert screen.SCREEN_MODEL == "CohereLabs/cohere-transcribe-2.0-nano"
    assert re.fullmatch(r"[0-9a-f]{40}", screen.SCREEN_REVISION)
