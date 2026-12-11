"""Grouping timed words into caption lines."""

from __future__ import annotations

from rawi_asr.lines import (
    MAX_LINE_SECONDS,
    MAX_LINE_WORDS,
    Line,
    Word,
    fit_lines,
    words_to_lines,
)

COMMA = "\N{ARABIC COMMA}"


def spoken(*texts: str, start: float = 0.0, each: float = 0.4, gap: float = 0.1):
    """Words spoken one after another, `gap` seconds apart."""
    words = []
    for text in texts:
        words.append(Word(start, start + each, text))
        start += each + gap
    return words


def assert_contract_rules(lines: list[Line], duration: float) -> None:
    previous_end = 0.0
    for line in lines:
        assert line.text.strip()
        assert line.end > line.start
        assert line.start >= previous_end
        assert line.end <= duration
        previous_end = line.end


def test_no_words_give_no_lines():
    assert words_to_lines([], 10.0) == []


def test_words_spoken_together_make_one_line():
    lines = words_to_lines(spoken("a", "b", "c", "d", start=1.0), 10.0)
    assert lines == [Line(1.0, 2.9, "a b c d")]


def test_a_pause_starts_a_new_line():
    words = spoken("a", "b", "c", start=0.5) + spoken("d", "e", "f", start=4.0)
    lines = words_to_lines(words, 10.0)
    assert lines == [Line(0.5, 1.9, "a b c"), Line(4.0, 5.4, "d e f")]


def test_a_short_gap_does_not_start_a_new_line():
    words = spoken("a", "b", "c") + spoken("d", "e", "f", start=1.9)
    assert len(words_to_lines(words, 10.0)) == 1


def test_a_sentence_end_starts_a_new_line():
    lines = words_to_lines(spoken("a", "b", "c.", "d", "e", "f"), 10.0)
    assert [line.text for line in lines] == ["a b c.", "d e f"]
    question = "c\N{ARABIC QUESTION MARK}"
    lines = words_to_lines(spoken("a", "b", question, "d", "e", "f"), 10.0)
    assert [line.text for line in lines] == [f"a b {question}", "d e f"]


def test_a_hesitation_after_two_words_does_not_leave_a_fragment():
    # "a b", a breath of 0.9 seconds, then the rest of the thought.
    words = spoken("a", "b") + spoken("c", "d", "e", "f", start=1.8)
    lines = words_to_lines(words, 10.0)
    assert [line.text for line in lines] == ["a b c d e f"]


def test_a_fragment_far_from_its_neighbours_stays_alone():
    words = (
        spoken("a", "b", "c")
        + spoken("yes", start=5.0)
        + spoken("d", "e", "f", start=9.0)
    )
    lines = words_to_lines(words, 12.0)
    assert [line.text for line in lines] == ["a b c", "yes", "d e f"]


def test_a_fragment_joins_the_nearer_line():
    words = (
        spoken("a", "b", "c")
        + spoken("d", start=2.3)  # 0.9 seconds after "c"
        + spoken("e", "f", "g", start=4.0)  # 1.3 seconds after "d"
    )
    lines = words_to_lines(words, 12.0)
    assert [line.text for line in lines] == ["a b c d", "e f g"]


def test_a_long_run_is_cut_into_lines_that_fit():
    words = spoken(*(f"w{n}" for n in range(40)))
    lines = words_to_lines(words, 30.0)
    assert len(lines) >= 3
    for line in lines:
        assert len(line.text.split()) <= MAX_LINE_WORDS
        assert line.end - line.start <= MAX_LINE_SECONDS
    assert " ".join(line.text for line in lines) == " ".join(w.text for w in words)
    assert_contract_rules(lines, 30.0)


def test_a_long_line_is_cut_at_its_longest_pause():
    words = spoken(*"abcdefgh") + spoken(*"ijklmnop", start=4.5)
    lines = words_to_lines(words, 20.0)
    assert [line.text for line in lines] == ["a b c d e f g h", "i j k l m n o p"]


def test_a_long_line_prefers_a_cut_after_a_comma():
    texts = [*"abcde", f"f{COMMA}", *"ghijklmn"]
    lines = words_to_lines(spoken(*texts), 20.0)
    assert lines[0].text.endswith(COMMA)
    assert [len(line.text.split()) for line in lines] == [6, 8]


def test_no_words_are_lost_or_reordered():
    words = (
        spoken(*(f"a{n}" for n in range(17)))
        + spoken("b0", start=12.0)
        + spoken(*(f"c{n}" for n in range(5)), start=20.0)
    )
    lines = words_to_lines(words, 40.0)
    assert " ".join(line.text for line in lines).split() == [w.text for w in words]


def test_times_are_rounded_to_hundredths():
    lines = words_to_lines([Word(0.123456, 0.987654, "a")], 5.0)
    assert lines == [Line(0.12, 0.99, "a")]


def test_empty_words_are_dropped():
    words = [Word(0.0, 0.5, "a"), Word(0.6, 0.9, "  "), Word(1.0, 1.4, "b")]
    assert words_to_lines(words, 5.0) == [Line(0.0, 1.4, "a b")]


def test_words_with_no_length_still_give_a_line_with_length():
    # Whisper can give a word the same start and end.
    lines = words_to_lines([Word(2.0, 2.0, "a")], 5.0)
    assert lines == [Line(2.0, 2.1, "a")]
    assert_contract_rules(lines, 5.0)


def test_times_are_kept_inside_the_clip():
    words = [Word(-0.5, 0.4, "a"), Word(0.5, 0.9, "b"), Word(1.0, 9.0, "c")]
    lines = words_to_lines(words, 3.0)
    assert lines == [Line(0.0, 3.0, "a b c")]


def test_words_that_overlap_or_run_backwards_keep_the_rules():
    words = [
        Word(0.0, 1.0, "a"),
        Word(0.8, 1.6, "b"),
        Word(1.5, 2.0, "c."),
        Word(1.2, 1.4, "d"),
        Word(1.3, 2.5, "e"),
        Word(2.4, 3.0, "f"),
    ]
    lines = words_to_lines(words, 3.0)
    assert_contract_rules(lines, 3.0)
    assert " ".join(line.text for line in lines).split() == [w.text for w in words]


def test_a_word_at_the_very_end_of_the_clip_is_not_lost():
    words = [*spoken("a", "b", "c."), Word(5.0, 5.0, "d")]
    lines = words_to_lines(words, 5.0)
    assert_contract_rules(lines, 5.0)
    assert " ".join(line.text for line in lines).split() == ["a", "b", "c.", "d"]


def test_fit_lines_orders_and_separates_lines():
    lines = fit_lines(
        [Line(4.0, 6.0, "second"), Line(0.0, 4.5, " first "), Line(6.0, 7.0, "  ")],
        10.0,
    )
    assert lines == [Line(0.0, 4.5, "first"), Line(4.5, 6.0, "second")]
    assert_contract_rules(lines, 10.0)


def test_fit_lines_joins_a_line_that_has_no_room_left():
    lines = fit_lines([Line(0.0, 5.0, "a"), Line(5.0, 5.0, "b")], 5.0)
    assert lines == [Line(0.0, 5.0, "a b")]
