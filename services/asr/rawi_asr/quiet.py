"""Cuts long stretches without speech out of a clip before a model hears it.

A model tuned on clips that always hold speech has never learned to write
nothing. Given half a minute of room noise it invents a phrase or repeats
one until it reaches its length limit, which takes about ten seconds, and
it can lose the quiet sentence that follows. The same models are fine when
the wait before the speech is short.

So the long stretches of steady background that `vad.quiet_stretches` finds
are shortened to a short pause, the model hears the shorter audio, and the
times of its words are moved back to where they belong in the clip.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from rawi_asr.config import ENGINE_SAMPLE_RATE
from rawi_asr.lines import Word
from rawi_asr.vad import Region

# This much background is kept next to whatever a stretch borders on, so
# the first and last sounds of a sentence keep their surroundings and the
# model still hears a pause where there was one.
KEPT_QUIET_SECONDS = 1.0
# The two sides of a cut are blended over this long, so the join makes no
# click.
BLEND_SECONDS = 0.01


@dataclass(frozen=True)
class Piece:
    """A part of the clip that is kept, and where it starts in the short audio."""

    short_start: float
    clip_start: float
    clip_end: float


@dataclass(frozen=True)
class ShortAudio:
    """A clip with its long quiet stretches cut out."""

    samples: np.ndarray
    pieces: tuple[Piece, ...]
    removed_seconds: float

    def in_clip(self, word: Word) -> Word:
        """Give a word timed in the short audio its times in the clip.

        A word is placed by its middle, so one that straddles a cut stays
        on one side of it instead of stretching over what was cut out.
        """
        middle = (word.start + word.end) / 2
        piece = self.pieces[0]
        for candidate in self.pieces:
            if candidate.short_start > middle:
                break
            piece = candidate
        shift = piece.clip_start - piece.short_start
        return Word(
            min(max(word.start + shift, piece.clip_start), piece.clip_end),
            min(max(word.end + shift, piece.clip_start), piece.clip_end),
            word.text,
        )


def cut_quiet(
    samples: np.ndarray,
    stretches: Sequence[Region],
    sample_rate: int = ENGINE_SAMPLE_RATE,
) -> ShortAudio | None:
    """Shorten each stretch to the background kept at its sides.

    At the start or the end of the clip a stretch borders on nothing on
    that side, so nothing is kept there. Returns None when there is
    nothing to cut.
    """
    total = len(samples)
    kept_samples = round(KEPT_QUIET_SECONDS * sample_rate)
    kept: list[tuple[int, int]] = []
    position = 0
    for begin, end in stretches:
        first = round(begin * sample_rate)
        last = round(end * sample_rate)
        first = 0 if first <= 0 else first + kept_samples
        last = total if last >= total else last - kept_samples
        if last <= first:
            continue
        if first > position:
            kept.append((position, first))
        position = max(position, last)
    if position == 0:
        return None
    if position < total:
        kept.append((position, total))

    blend = round(BLEND_SECONDS * sample_rate)
    joined = samples[kept[0][0] : kept[0][1]]
    pieces = [Piece(0.0, kept[0][0] / sample_rate, kept[0][1] / sample_rate)]
    for first, last in kept[1:]:
        piece = samples[first:last]
        overlap = min(blend, len(joined), len(piece))
        rise = np.linspace(0.0, 1.0, overlap, endpoint=False, dtype=np.float32)
        mixed = joined[len(joined) - overlap :] * (1.0 - rise) + piece[:overlap] * rise
        short_start = (len(joined) - overlap) / sample_rate
        joined = np.concatenate(
            [joined[: len(joined) - overlap], mixed, piece[overlap:]]
        ).astype(samples.dtype, copy=False)
        pieces.append(Piece(short_start, first / sample_rate, last / sample_rate))
    return ShortAudio(joined, tuple(pieces), (total - len(joined)) / sample_rate)
