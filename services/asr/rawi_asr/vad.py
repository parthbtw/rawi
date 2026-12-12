"""Finds where a clip is loud enough to be speech.

This is a plain energy check, not a trained voice detector. It does three
jobs. It lets the service answer a silent clip with no lines without waking
the model. It gives caption lines their times when a model's own word
timestamps cannot be trusted. And it gives a second opinion on word
timestamps, so drift in them can be measured.

It works on recordings where speech is clearly louder than the room. Loud
steady noise or music under the speech will hide the pauses from it.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from rawi_asr.config import ENGINE_SAMPLE_RATE

FRAME_SECONDS = 0.02
# Frames quieter than this never count as speech, whatever the rest of the
# clip sounds like. Measured against full scale.
ABSOLUTE_FLOOR_DB = -55.0
# Speech must stand this far above the quiet parts of the clip.
ABOVE_NOISE_DB = 10.0
# A clip that is no louder than NOISE_CEILING_DB, and whose loud and quiet
# frames are closer together than MIN_DYNAMIC_RANGE_DB, is the steady hiss
# of a room or a microphone, not speech.
NOISE_CEILING_DB = -30.0
MIN_DYNAMIC_RANGE_DB = 6.0
# A stretch whose loud and quiet frames are closer together than this holds
# nothing but steady background. Faint speech under the speech threshold
# still stands out by more than this.
STEADY_RANGE_DB = 4.0
# A stretch of steady background at least this long is cut out of the audio
# before a model hears it. Models tuned on clips that always hold speech
# write words for a long stretch of nothing, and take seconds to do it.
LONG_QUIET_SECONDS = 5.0
# A dip shorter than this inside speech does not end the region.
MIN_SILENCE_SECONDS = 0.3
# A burst shorter than this is a click, not speech.
MIN_SPEECH_SECONDS = 0.1
# Each region is widened by this much, because the first and last sounds of
# a word are quiet.
PAD_SECONDS = 0.1

Region = tuple[float, float]


def speech_regions(
    samples: np.ndarray,
    sample_rate: int = ENGINE_SAMPLE_RATE,
    *,
    min_silence: float = MIN_SILENCE_SECONDS,
) -> list[Region]:
    """Return the (start, end) spans of the clip that hold speech, in order."""
    levels = _frame_levels(samples, sample_rate)
    if levels.size == 0:
        return []
    total = len(samples) / sample_rate
    regions = _regions(
        _active_frames(levels, float(np.percentile(levels, 95))), total, min_silence
    )
    if not regions:
        # The level of the loud parts was read from the whole clip. That
        # misses a short sentence in a long quiet recording, where speech
        # is only a few frames in a hundred, so a clip that seems to hold
        # nothing is judged again by its loudest moment.
        regions = _regions(
            _active_frames(levels, _loudest_moment(levels)), total, min_silence
        )
    return regions


def _regions(active: np.ndarray, total: float, min_silence: float) -> list[Region]:
    """Turn marked frames into padded spans, dropping dips and clicks."""
    regions: list[Region] = []
    start: int | None = None
    for position, is_active in enumerate([*active.tolist(), False]):
        if is_active and start is None:
            start = position
        elif not is_active and start is not None:
            regions.append((start * FRAME_SECONDS, position * FRAME_SECONDS))
            start = None

    merged: list[Region] = []
    for region in regions:
        if merged and region[0] - merged[-1][1] < min_silence:
            merged[-1] = (merged[-1][0], region[1])
        else:
            merged.append(region)

    padded: list[Region] = []
    for begin, end in merged:
        if end - begin < MIN_SPEECH_SECONDS:
            continue
        begin = max(begin - PAD_SECONDS, padded[-1][1] if padded else 0.0)
        padded.append((begin, min(end + PAD_SECONDS, total)))
    return padded


def _active_frames(levels: np.ndarray, loud: float) -> np.ndarray:
    """Mark the frames that are speech, given the level of the loud parts."""
    nothing = np.zeros(levels.size, dtype=bool)
    quiet = float(np.percentile(levels, 10))
    if loud < ABSOLUTE_FLOOR_DB:
        return nothing
    if loud < NOISE_CEILING_DB and loud - quiet < MIN_DYNAMIC_RANGE_DB:
        return nothing
    # The threshold sits above the quiet parts, never below the absolute
    # floor, and always under the loud parts so some frames can pass.
    threshold = min(max(quiet + ABOVE_NOISE_DB, ABSOLUTE_FLOOR_DB), loud - 3.0)
    return levels > threshold


def _loudest_moment(levels: np.ndarray) -> float:
    """The level that the loudest MIN_SPEECH_SECONDS of the clip reach.

    One or two loud frames are a click, so the single loudest frame is not
    used.
    """
    frames = min(levels.size, max(1, round(MIN_SPEECH_SECONDS / FRAME_SECONDS)))
    return float(np.partition(levels, -frames)[-frames])


def split_long_regions(
    regions: Sequence[Region],
    samples: np.ndarray,
    max_seconds: float,
    sample_rate: int = ENGINE_SAMPLE_RATE,
) -> list[Region]:
    """Cut every region longer than `max_seconds` at its quietest moment."""
    result: list[Region] = []
    for region in regions:
        result.extend(_split_region(region, samples, max_seconds, sample_rate))
    return result


def _split_region(
    region: Region, samples: np.ndarray, max_seconds: float, sample_rate: int
) -> list[Region]:
    begin, end = region
    if end - begin <= max_seconds:
        return [region]
    # Look for the quietest frame in the middle half, so neither side ends
    # up as a sliver.
    quarter = (end - begin) / 4
    first = int((begin + quarter) * sample_rate)
    last = int((end - quarter) * sample_rate)
    levels = _frame_levels(samples[first:last], sample_rate)
    if levels.size == 0:
        cut = (begin + end) / 2
    else:
        cut = first / sample_rate + (int(np.argmin(levels)) + 0.5) * FRAME_SECONDS
    return [
        *_split_region((begin, cut), samples, max_seconds, sample_rate),
        *_split_region((cut, end), samples, max_seconds, sample_rate),
    ]


def steady_until(
    samples: np.ndarray, seconds: float, sample_rate: int = ENGINE_SAMPLE_RATE
) -> bool:
    """Whether the clip holds only steady background up to `seconds`.

    True for silence and for an even hiss. False when anything stands out
    from the background, such as faint speech that `speech_regions` did not
    count as speech, a cough or a door.
    """
    levels = _frame_levels(samples[: max(0, int(seconds * sample_rate))], sample_rate)
    if levels.size == 0:
        return False
    spread = float(np.percentile(levels, 95) - np.percentile(levels, 10))
    return spread < STEADY_RANGE_DB


def quiet_stretches(
    samples: np.ndarray,
    regions: Sequence[Region],
    sample_rate: int = ENGINE_SAMPLE_RATE,
    *,
    min_seconds: float = LONG_QUIET_SECONDS,
) -> list[Region]:
    """Return the long stretches outside `regions` that hold only background.

    A stretch is a run of at least `min_seconds` in which no frame stands
    out from the quiet level around it: before the first region, between
    two regions or after the last. Anything that stands out, such as faint
    speech that `speech_regions` did not count, a cough or a door, ends the
    run, so it is never inside a stretch.
    """
    total = len(samples) / sample_rate
    edges = [0.0, *(edge for region in regions for edge in region), total]
    stretches: list[Region] = []
    for begin, end in zip(edges[::2], edges[1::2], strict=True):
        stretches.extend(_steady_runs(samples, begin, end, sample_rate, min_seconds))
    return stretches


def _steady_runs(
    samples: np.ndarray,
    begin: float,
    end: float,
    sample_rate: int,
    min_seconds: float,
) -> list[Region]:
    """The runs of background frames between `begin` and `end`."""
    first = int(begin * sample_rate)
    levels = _frame_levels(samples[first : int(end * sample_rate)], sample_rate)
    if levels.size == 0:
        return []
    floor = float(np.percentile(levels, 10))
    background = levels <= floor + STEADY_RANGE_DB
    offset = first / sample_rate
    runs: list[Region] = []
    start: int | None = None
    for position, is_background in enumerate([*background.tolist(), False]):
        if is_background and start is None:
            start = position
        elif not is_background and start is not None:
            if (position - start) * FRAME_SECONDS >= min_seconds:
                # A run that reaches the edge of the gap ends there, not at
                # the last whole frame.
                runs.append(
                    (
                        begin if start == 0 else offset + start * FRAME_SECONDS,
                        end
                        if position == levels.size
                        else offset + position * FRAME_SECONDS,
                    )
                )
            start = None
    return runs


def share_inside(spans: Sequence[Region], regions: Sequence[Region]) -> float:
    """The share of `spans` whose middle falls inside a speech region.

    Used to check word timestamps against the audio: when a model's timing
    is sound, nearly every word sits where the clip is loud. Returns 1.0
    when there are no spans.
    """
    if not spans:
        return 1.0
    inside = 0
    for begin, end in spans:
        middle = (begin + end) / 2
        if any(left <= middle <= right for left, right in regions):
            inside += 1
    return inside / len(spans)


def _frame_levels(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    """Loudness of each frame in decibels against full scale."""
    frame = max(1, round(FRAME_SECONDS * sample_rate))
    count = len(samples) // frame
    if count == 0:
        return np.zeros(0)
    frames = np.asarray(samples[: count * frame], dtype=np.float64).reshape(
        count, frame
    )
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    return 20.0 * np.log10(rms + 1e-10)
