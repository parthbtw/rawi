"""Turns timed words into caption lines.

A speech model gives one long run of words, each with a start and an end.
A caption line is a few seconds of that speech: the words between two
pauses, cut again when it runs too long to read. docs/contract.md asks for
lines in time order that do not overlap, with an end after the start and
text that is never empty. Everything returned from here keeps those rules.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

# A silence this long between two words starts a new line.
PAUSE_SECONDS = 0.8
# A line with fewer words than this is joined to the line next to it, when
# the silence between them is shorter than MERGE_GAP_SECONDS. A speaker who
# hesitates after two words has not finished the thought.
MIN_LINE_WORDS = 3
MERGE_GAP_SECONDS = 1.5
# A line longer than either limit is cut again at its best break.
MAX_LINE_WORDS = 12
MAX_LINE_SECONDS = 7.0
# No line is shorter than this, so `end` is always after `start`.
MIN_LINE_SECONDS = 0.1

# A word ending in one of these closes a sentence.
_SENTENCE_END = (".", "?", "!", "\N{ARABIC QUESTION MARK}", "\N{ARABIC FULL STOP}")
# A word ending in one of these is a good place to cut a long line.
_CLAUSE_END = (",", ";", ":", "\N{ARABIC COMMA}", "\N{ARABIC SEMICOLON}")
# How much a clause mark is worth against a pause, in seconds, when a long
# line needs a cut.
_CLAUSE_BONUS = 0.25


@dataclass(frozen=True)
class Word:
    """One word and when it was spoken, in seconds from the clip start."""

    start: float
    end: float
    text: str


@dataclass(frozen=True)
class Line:
    """One caption line."""

    start: float
    end: float
    text: str


def words_to_lines(words: Iterable[Word], duration: float) -> list[Line]:
    """Group words into caption lines that follow the contract rules."""
    cleaned = _clean(words, duration)
    groups: list[list[Word]] = []
    for group in _join_fragments(_split_at_pauses(cleaned)):
        groups.extend(_split_long(group))
    return fit_lines(
        (
            Line(group[0].start, group[-1].end, " ".join(w.text for w in group))
            for group in groups
        ),
        duration,
    )


def fit_lines(lines: Iterable[Line], duration: float) -> list[Line]:
    """Make lines ordered, not overlapping and inside the clip.

    Times are rounded to hundredths of a second. A line with no text is
    dropped. A line squeezed to nothing by its neighbours is joined to the
    line before it.
    """
    fitted: list[Line] = []
    floor = 0.0
    for line in sorted(lines, key=lambda item: (item.start, item.end)):
        text = " ".join(line.text.split())
        if not text:
            continue
        start = round(min(max(line.start, floor), duration), 2)
        end = round(min(max(line.end, start + MIN_LINE_SECONDS), duration), 2)
        if end <= start:
            # No room left before the end of the clip.
            if fitted:
                last = fitted[-1]
                fitted[-1] = Line(last.start, last.end, f"{last.text} {text}")
                continue
            start = round(max(0.0, end - MIN_LINE_SECONDS), 2)
            if end <= start:
                continue
        fitted.append(Line(start, end, text))
        floor = end
    return fitted


def _clean(words: Iterable[Word], duration: float) -> list[Word]:
    """Drop empty words and keep every time inside the clip and in order."""
    cleaned: list[Word] = []
    previous_start = 0.0
    for word in words:
        text = word.text.strip()
        if not text:
            continue
        start = min(max(word.start, previous_start, 0.0), duration)
        end = min(max(word.end, start), duration)
        cleaned.append(Word(start, end, text))
        previous_start = start
    return cleaned


def _split_at_pauses(words: Sequence[Word]) -> list[list[Word]]:
    groups: list[list[Word]] = []
    current: list[Word] = []
    for word in words:
        if current and (
            word.start - current[-1].end >= PAUSE_SECONDS
            or current[-1].text.endswith(_SENTENCE_END)
        ):
            groups.append(current)
            current = []
        current.append(word)
    if current:
        groups.append(current)
    return groups


def _join_fragments(groups: list[list[Word]]) -> list[list[Word]]:
    """Join each very short line to its nearer neighbour, if it is close."""
    groups = [list(group) for group in groups]
    position = 0
    while position < len(groups):
        group = groups[position]
        if len(group) >= MIN_LINE_WORDS or len(groups) == 1:
            position += 1
            continue
        before = group[0].start - groups[position - 1][-1].end if position > 0 else None
        after = (
            groups[position + 1][0].start - group[-1].end
            if position + 1 < len(groups)
            else None
        )
        if (
            after is not None
            and after < MERGE_GAP_SECONDS
            and (before is None or after <= before)
        ):
            groups[position + 1] = group + groups[position + 1]
            del groups[position]
        elif before is not None and before < MERGE_GAP_SECONDS:
            groups[position - 1] = groups[position - 1] + group
            del groups[position]
        else:
            position += 1
    return groups


def _too_long(words: Sequence[Word]) -> bool:
    return (
        len(words) > MAX_LINE_WORDS or words[-1].end - words[0].start > MAX_LINE_SECONDS
    )


def _split_long(words: list[Word]) -> list[list[Word]]:
    """Cut a line that is too long, at its longest pause or a clause mark."""
    if len(words) < 2 or not _too_long(words):
        return [words]
    middle = len(words) / 2

    def score(cut: int) -> tuple[float, float]:
        before, after = words[cut - 1], words[cut]
        worth = after.start - before.end
        if before.text.endswith(_CLAUSE_END):
            worth += _CLAUSE_BONUS
        # Between equal breaks, the one nearest the middle wins.
        return (round(worth, 3), -abs(cut - middle))

    # A cut leaves a few words on each side when the line allows it.
    margin = max(1, min(MIN_LINE_WORDS, len(words) // 2))
    cut = max(range(margin, len(words) - margin + 1), key=score)
    return _split_long(words[:cut]) + _split_long(words[cut:])
