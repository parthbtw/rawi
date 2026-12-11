"""The stub model: fixed fake Arabic captions with realistic timing.

It lets the web app be built before the real model exists. The captions are
placeholder sentences, not a transcript of the audio. Only the timing follows
the audio: a caption appears once enough audio has arrived to cover it.

The same timeline drives both endpoints, so a clip sent to POST /transcribe
gets the captions a live session of the same length would have produced.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from rawi_asr.audio import DecodedAudio
from rawi_asr.config import STUB_MODEL_ID
from rawi_asr.lines import Line

# Placeholder sentences about Al Dhafra heritage. They repeat in this order
# for as long as audio keeps arriving.
SCRIPT: tuple[str, ...] = (
    "السلام عليكم ورحمة الله وبركاته",
    "أنا من أهل الظفرة وبخبركم عن حياتنا قبل",
    "كنا نسكن في ليوا بين النخيل والرمال",
    "في الصيف نجني الرطب ونسويه تمر",
    "أبوي كان يربي الهجن ويشارك في المزاينة",
    "والصقارة هواية ورثناها من أجدادنا",
    "أمي كانت تغزل السدو وتسف الخوص",
    "وأهل البحر كانوا يغوصون على اللؤلؤ",
    "الضيف نستقبله بالقهوة والتمر",
    "والشاعر يقول القصيد في المجلس",
    "هذا تراثنا ولازم نحافظ عليه",
    "وشكرا لكم على حسن الاستماع",
)

# Timing of the fake speech, in seconds.
LEAD_IN = 0.3  # silence before the first sentence
SECONDS_PER_WORD = 0.4  # about 150 words a minute
PAUSE = 0.35  # silence between sentences

# Times are compared with a small tolerance so that audio arriving in chunks
# gives the same captions as the same audio arriving all at once.
_EPSILON = 1e-9


@dataclass(frozen=True)
class Caption:
    """One caption update. `kind` is `partial` or `final`."""

    kind: Literal["partial", "final"]
    segment_id: int
    start: float
    end: float
    text: str


@dataclass(frozen=True)
class _ScriptSegment:
    start: float
    end: float
    words: tuple[str, ...]


_WORDS: tuple[tuple[str, ...], ...] = tuple(tuple(line.split()) for line in SCRIPT)


def _build_offsets() -> tuple[tuple[float, ...], float]:
    offsets = []
    position = 0.0
    for words in _WORDS:
        offsets.append(position)
        position += len(words) * SECONDS_PER_WORD + PAUSE
    return tuple(offsets), position


_OFFSETS, _CYCLE_SECONDS = _build_offsets()


def _script_segment(index: int) -> _ScriptSegment:
    """Where sentence number `index` sits on the endless fake timeline."""
    cycle, position = divmod(index, len(_WORDS))
    words = _WORDS[position]
    start = LEAD_IN + cycle * _CYCLE_SECONDS + _OFFSETS[position]
    return _ScriptSegment(start, start + len(words) * SECONDS_PER_WORD, words)


def _seconds(value: float) -> float:
    return round(value, 2)


class StubStream:
    """Produces the fake captions for one stretch of audio.

    Call `advance` with the total seconds of audio received so far, as often
    as audio arrives, then `finish` once when the audio ends.
    """

    def __init__(self) -> None:
        self._segment_id = 0
        self._words_sent = 0
        self._audio_seconds = 0.0

    def advance(self, audio_seconds: float) -> list[Caption]:
        """Return the captions that become due now that more audio is in."""
        self._audio_seconds = max(self._audio_seconds, audio_seconds)
        now = self._audio_seconds
        captions: list[Caption] = []
        while True:
            segment = _script_segment(self._segment_id)
            if now + _EPSILON >= segment.end:
                captions.append(
                    Caption(
                        "final",
                        self._segment_id,
                        _seconds(segment.start),
                        _seconds(segment.end),
                        " ".join(segment.words),
                    )
                )
                self._segment_id += 1
                self._words_sent = 0
                continue
            words_spoken = self._words_spoken(segment, now)
            if words_spoken > self._words_sent:
                self._words_sent = words_spoken
                captions.append(
                    Caption(
                        "partial",
                        self._segment_id,
                        _seconds(segment.start),
                        _seconds(now),
                        " ".join(segment.words[:words_spoken]),
                    )
                )
            return captions

    def finish(self) -> list[Caption]:
        """Close the sentence that was being spoken when the audio ended.

        A sentence with no finished word yet is dropped: no caption was ever
        sent for it, so there is nothing to close.
        """
        segment = _script_segment(self._segment_id)
        words_spoken = self._words_spoken(segment, self._audio_seconds)
        if words_spoken == 0:
            return []
        caption = Caption(
            "final",
            self._segment_id,
            _seconds(segment.start),
            _seconds(self._audio_seconds),
            " ".join(segment.words[:words_spoken]),
        )
        self._segment_id += 1
        self._words_sent = 0
        return [caption]

    @staticmethod
    def _words_spoken(segment: _ScriptSegment, now: float) -> int:
        if now <= segment.start:
            return 0
        return int((now - segment.start + _EPSILON) / SECONDS_PER_WORD)


class StubEngine:
    """The engine selected by RAWI_MODEL_ID=stub."""

    model_id = STUB_MODEL_ID
    model_revision = None
    streaming = True

    def transcribe(self, audio: DecodedAudio) -> list[Line]:
        """Return the fake lines for a clip. Only its length is used."""
        return [
            Line(caption.start, caption.end, caption.text)
            for caption in self.final_captions(audio.duration)
        ]

    def final_captions(self, duration: float) -> list[Caption]:
        """Return the final captions for a clip that is `duration` seconds."""
        stream = StubStream()
        captions = stream.advance(duration) + stream.finish()
        return [caption for caption in captions if caption.kind == "final"]

    def open_stream(self) -> StubStream:
        return StubStream()
