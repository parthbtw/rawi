"""Optional pauses for training clips, so the model learns when to write nothing.

Every training clip is speech from its first sample to its last. A model
trained on such clips alone learns that audio always holds words: the first
full run wrote invented phrases during silence and missed quiet speech that
came after a long wait. With the switch on, in every epoch:

- about 45 in 100 clips get a stretch without speech before the speech,
  after it or both. The stretch is silence or faint noise, and the clip stays
  under the 30 second limit. About half of these are also made quieter.
- about 6 in 100 clips are swapped for a clip with no speech at all, 2 to
  29.5 seconds long, whose transcript is empty.

Dev clips are never changed. What happens to a clip depends only on the seed,
the epoch and the clip's position, so a resumed run hears exactly what an
unbroken run would. The plan for a clip is made from its length alone, so the
lengths of an epoch are known before any audio is read and a batch still
holds clips of similar length.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from rawi_train.config import MAX_CLIP_SECONDS, SAMPLE_RATE
from rawi_train.data import Clip

PLAIN, PAUSE, NO_SPEECH = "plain", "pause", "no_speech"
PAUSE_SHARE = 0.45
NO_SPEECH_SHARE = 0.06
# Of the clips that get a pause, the share that is also made quieter.
QUIET_SHARE = 0.5
# The longest clip training may meet, a little under the limit of the models.
MAX_SECONDS = MAX_CLIP_SECONDS - 0.5
MIN_PAUSE_SECONDS = 2.0
MIN_NO_SPEECH_SECONDS = 2.0
# A quieter clip has its loudest sample between these two values.
QUIET_PEAKS = (0.03, 0.3)
# Noise is given as its standard deviation, where full scale is 1.0.
NOISE_LEVELS = (0.0005, 0.01)
NO_SPEECH_NOISE_LEVELS = (0.0005, 0.02)
# The share of pauses and of speech free clips that are digital silence.
SILENT_SHARE = 0.3
# Noise under speech stays this many times below the speech's loudest sample.
_SPEECH_OVER_NOISE = 20.0
# Where the stretch without speech goes, and how often.
_PLACES = ("before", "after", "both")
_PLACE_SHARES = (0.5, 0.2, 0.3)
# Keeps these random numbers apart from the ones the noise switch draws.
_STREAM = 7


@dataclass(frozen=True)
class Plan:
    """What happens to one training clip in one epoch."""

    kind: str
    # The length of the clip as the model will hear it.
    seconds: float
    # Seconds without speech before and after the speech.
    lead: float = 0.0
    tail: float = 0.0
    # The loudest sample of the speech when it is made quieter.
    peak: float | None = None
    # Standard deviation of the noise. 0 is digital silence.
    noise: float = 0.0
    # 0 is white noise (hiss), 0.5 pink (wind), 1 brown (rumble).
    colour: float = 0.0


def _rng(seed: int, epoch: int, index: int, part: int) -> np.random.Generator:
    return np.random.default_rng([seed, epoch, index, _STREAM, part])


def _log_uniform(rng: np.random.Generator, low: float, high: float) -> float:
    return float(np.exp(rng.uniform(np.log(low), np.log(high))))


def _noise_level(rng: np.random.Generator, levels: tuple[float, float]) -> float:
    if rng.random() < SILENT_SHARE:
        return 0.0
    return _log_uniform(rng, *levels)


def plan(seed: int, epoch: int, index: int, seconds: float) -> Plan:
    """The plan for the clip at `index`, which is `seconds` long, in `epoch`."""
    rng = _rng(seed, epoch, index, 0)
    draw = rng.random()
    if draw < NO_SPEECH_SHARE:
        return Plan(
            NO_SPEECH,
            seconds=float(rng.uniform(MIN_NO_SPEECH_SECONDS, MAX_SECONDS)),
            noise=_noise_level(rng, NO_SPEECH_NOISE_LEVELS),
            colour=float(rng.choice([0.0, 0.5, 1.0])),
        )
    room = MAX_SECONDS - seconds
    if draw >= NO_SPEECH_SHARE + PAUSE_SHARE or room < MIN_PAUSE_SECONDS:
        return Plan(PLAIN, seconds=seconds)
    pause = float(rng.uniform(MIN_PAUSE_SECONDS, room))
    place = str(rng.choice(_PLACES, p=_PLACE_SHARES))
    before = {"before": 1.0, "after": 0.0, "both": float(rng.uniform(0.2, 0.8))}[place]
    quiet = rng.random() < QUIET_SHARE
    return Plan(
        PAUSE,
        seconds=seconds + pause,
        lead=pause * before,
        tail=pause * (1.0 - before),
        peak=_log_uniform(rng, *QUIET_PEAKS) if quiet else None,
        noise=_noise_level(rng, NOISE_LEVELS),
        colour=float(rng.choice([0.0, 0.5, 1.0])),
    )


def epoch_seconds(durations: Sequence[float], seed: int, epoch: int) -> list[float]:
    """The length of every training clip in `epoch`, with the switch on."""
    return [
        plan(seed, epoch, index, seconds).seconds
        for index, seconds in enumerate(durations)
    ]


def noise(
    rng: np.random.Generator, length: int, level: float, colour: float
) -> np.ndarray:
    """`length` samples of noise with standard deviation `level`."""
    if level <= 0.0 or length == 0:
        return np.zeros(length, dtype=np.float64)
    spectrum = np.fft.rfft(rng.standard_normal(length))
    frequencies = np.arange(len(spectrum), dtype=np.float64)
    frequencies[0] = 1.0
    shaped = np.fft.irfft(spectrum / frequencies**colour, n=length)
    return shaped * (level / (float(np.std(shaped)) + 1e-12))


def _samples(seconds: float) -> int:
    return round(seconds * SAMPLE_RATE)


def apply(clip: Clip, planned: Plan, rng: np.random.Generator) -> Clip:
    """Return `clip` as `planned` says the model should hear it."""
    if planned.kind == PLAIN:
        return clip
    if planned.kind == NO_SPEECH:
        audio = noise(rng, _samples(planned.seconds), planned.noise, planned.colour)
        return Clip(
            f"{clip.id}+no-speech", clip.source, audio.astype(np.float32), text=""
        )
    speech = clip.audio.astype(np.float64)
    loudest = float(np.max(np.abs(speech))) if len(speech) else 0.0
    if planned.peak is not None and loudest > planned.peak:
        speech = speech * (planned.peak / loudest)
        loudest = planned.peak
    lead, tail = _samples(planned.lead), _samples(planned.tail)
    audio = np.zeros(lead + len(speech) + tail, dtype=np.float64)
    audio[lead : lead + len(speech)] = speech
    # The same faint noise runs under the wait and under the speech, as the
    # hum of a room does. It is kept well below the speech.
    level = min(planned.noise, loudest / _SPEECH_OVER_NOISE)
    audio += noise(rng, len(audio), level, planned.colour)
    return Clip(
        clip.id, clip.source, np.clip(audio, -1.0, 1.0).astype(np.float32), clip.text
    )


class PausedClips(Sequence[Clip]):
    """The training clips of one epoch with the pauses switch on."""

    def __init__(
        self, clips: Sequence[Clip], durations: Sequence[float], seed: int, epoch: int
    ) -> None:
        self.clips = clips
        self.durations = durations
        self.seed = seed
        self.epoch = epoch

    def __len__(self) -> int:
        return len(self.clips)

    def __getitem__(self, index: int) -> Clip:  # type: ignore[override]
        planned = plan(self.seed, self.epoch, index, self.durations[index])
        rng = _rng(self.seed, self.epoch, index, 1)
        return apply(self.clips[index], planned, rng)
