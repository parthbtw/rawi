"""The fake caption timeline, tested without any web layer."""

from __future__ import annotations

import pytest

from rawi_asr.stub import SCRIPT, Caption, StubEngine, StubStream


def run_stream(total_seconds: float, step: float) -> list[Caption]:
    """Feed `total_seconds` of audio in chunks of `step`, then finish."""
    stream = StubStream()
    captions: list[Caption] = []
    steps = round(total_seconds / step)
    for number in range(1, steps + 1):
        captions += stream.advance(number * step)
    return captions + stream.finish()


def finals(captions: list[Caption]) -> list[Caption]:
    return [caption for caption in captions if caption.kind == "final"]


def test_script_lines_are_arabic_and_never_empty():
    assert len(SCRIPT) >= 5
    for line in SCRIPT:
        assert line.strip() == line
        assert line
        assert any(0x0600 <= ord(character) <= 0x06FF for character in line)


@pytest.mark.parametrize("duration", [0.0, 0.2, 0.69])
def test_a_clip_too_short_for_one_word_has_no_segments(duration):
    assert StubEngine().final_captions(duration) == []


def test_first_sentence_timing_is_fixed():
    # 0.3 s of lead in, then five words at 0.4 s each.
    captions = StubEngine().final_captions(2.5)
    assert captions == [Caption("final", 0, 0.3, 2.3, SCRIPT[0])]


def test_a_clip_that_ends_mid_sentence_keeps_only_the_words_spoken():
    # At 1.6 s the first sentence has had 1.3 s, enough for three words.
    captions = StubEngine().final_captions(1.6)
    assert captions == [Caption("final", 0, 0.3, 1.6, " ".join(SCRIPT[0].split()[:3]))]


@pytest.mark.parametrize("duration", [1.0, 6.4, 37.3, 300.0, 1800.0])
def test_transcribe_follows_the_segment_rules(duration):
    captions = StubEngine().final_captions(duration)
    assert captions, "a clip this long should have speech"
    assert [caption.segment_id for caption in captions] == list(range(len(captions)))
    previous_end = 0.0
    for caption in captions:
        assert caption.kind == "final"
        assert caption.text
        assert caption.end > caption.start
        assert caption.start >= previous_end
        previous_end = caption.end
    assert previous_end <= duration


def test_the_script_repeats_when_the_audio_outlasts_it():
    captions = StubEngine().final_captions(300.0)
    assert len(captions) > len(SCRIPT)
    assert captions[len(SCRIPT)].text == SCRIPT[0]


def test_speech_pace_is_realistic():
    captions = StubEngine().final_captions(120.0)
    words = sum(len(caption.text.split()) for caption in captions)
    words_per_minute = words / 2
    assert 90 <= words_per_minute <= 180


@pytest.mark.parametrize("step", [0.01, 0.05, 0.25, 1.0, 7.5])
def test_chunk_size_does_not_change_the_final_captions(step):
    assert finals(run_stream(60.0, step)) == StubEngine().final_captions(60.0)


def test_partials_grow_word_by_word_and_end_in_one_final():
    captions = [c for c in run_stream(2.5, 0.05) if c.segment_id == 0]
    words = SCRIPT[0].split()
    assert [c.kind for c in captions] == ["partial"] * 4 + ["final"]
    for count, caption in enumerate(captions[:-1], start=1):
        assert caption.text == " ".join(words[:count])
        assert caption.start == 0.3
        assert caption.end == pytest.approx(0.3 + 0.4 * count, abs=0.05)
    assert captions[-1] == Caption("final", 0, 0.3, 2.3, SCRIPT[0])


def test_every_sentence_gets_its_partials_from_the_first_word():
    # Three sentences, fed in small steps. Each one must build up word by
    # word again, starting from its first word.
    captions = run_stream(10.0, 0.05)
    for segment_id in range(3):
        words = SCRIPT[segment_id].split()
        texts = [c.text for c in captions if c.segment_id == segment_id]
        assert texts == [
            *(" ".join(words[:count]) for count in range(1, len(words))),
            SCRIPT[segment_id],
        ]


def test_a_large_chunk_gives_finals_without_partials():
    stream = StubStream()
    captions = stream.advance(6.0)
    assert [(c.kind, c.segment_id) for c in captions] == [
        ("final", 0),
        ("final", 1),
    ]


def test_finish_before_any_word_sends_nothing():
    stream = StubStream()
    assert stream.advance(0.5) == []
    assert stream.finish() == []


def test_advance_ignores_time_going_backwards():
    stream = StubStream()
    stream.advance(1.2)
    assert stream.advance(0.4) == []
    assert stream.finish() == [
        Caption("final", 0, 0.3, 1.2, " ".join(SCRIPT[0].split()[:2]))
    ]
