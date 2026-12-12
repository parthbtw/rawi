"""Real Arabic speech for checking a running speech service.

No audio file is kept in this repository. The two clips used here are
fetched when a check runs, from the public test files of the Hugging Face
repo CohereLabs/cohere-transcribe-2.0 at one pinned commit, and their
SHA-256 is verified. They are read speech from the FLEURS dataset (Google,
CC BY 4.0), in Modern Standard Arabic. Each is one sentence.

This file needs only the Python standard library, so it also runs with a
plain `python3`. Run from services/asr, it writes the clips the README's
curl commands use into the current folder:

    python3 check_clips.py
"""

from __future__ import annotations

import hashlib
import io
import sys
import urllib.request
import wave
from dataclasses import dataclass
from pathlib import Path

SOURCE_REPO = "CohereLabs/cohere-transcribe-2.0"
SOURCE_REVISION = "e317dfd3fbb332e2478a9d8f6672a5a73731ce6b"
SOURCE_URL = (
    f"https://huggingface.co/{SOURCE_REPO}/resolve/{SOURCE_REVISION}/tests/audio/"
)
SAMPLE_RATE = 16000
# Silence put between the two utterances.
GAP_SECONDS = 2.0
DOWNLOAD_TIMEOUT_SECONDS = 60.0


@dataclass(frozen=True)
class SpeechClip:
    name: str
    sha256: str
    # What is said in the clip, from the dataset.
    reference: str


SPEECH_CLIPS: tuple[SpeechClip, ...] = (
    SpeechClip(
        "ar_eg-1672__row_000408.wav",
        "d5c8303190eba255f28bbcd7f2dcf2b952972975ab57e1ee4accd0a41e2bb3d7",
        "لا تجعل القماش يصبح ساخنًا أكثر من اللازم مما قد يؤدي إلى انكماشه "
        "أو احتراقه في أسوأ الحالات",
    ),
    SpeechClip(
        "ar_eg-1795__row_000336.wav",
        "c1ecf6ba3b0b2fff7742a256dd5a4e8e7e5562c49f159b003845ba71cfa0d4ba",
        "ومنذ عام 1988 توجّب أن تكون صناديق الاقتراع شفافة بحيث يمكن للناخبين "
        "والمراقبين أن يتأكدوا من عدم وجود مغلفات في بداية التصويت وأنه لا يتم "
        "إضافة مغلفات إلا مغلفات الناخبين المسجلين والمصرّح لهم حسب الأصول "
        "والمفوضين",
    ),
)


class ClipProblem(Exception):
    """A clip could not be fetched or is not the file that was expected."""


@dataclass(frozen=True)
class Utterance:
    """Where one sentence sits inside a joined clip, in seconds."""

    start: float
    end: float
    reference: str


@dataclass(frozen=True)
class JoinedClip:
    wav: bytes
    duration: float
    utterances: tuple[Utterance, ...]


def fetch(clip: SpeechClip) -> bytes:
    """Download one clip and check that it is the expected file."""
    url = SOURCE_URL + clip.name
    try:
        with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as answer:
            data = answer.read()
    except OSError as error:
        raise ClipProblem(f"could not download {url}: {error!r}") from error
    found = hashlib.sha256(data).hexdigest()
    if found != clip.sha256:
        raise ClipProblem(f"{url} has SHA-256 {found}, expected {clip.sha256}")
    return data


def pcm_of(wav: bytes) -> bytes:
    """The raw samples of a 16 kHz mono 16 bit WAV file."""
    try:
        with wave.open(io.BytesIO(wav), "rb") as reader:
            shape = (
                reader.getframerate(),
                reader.getnchannels(),
                reader.getsampwidth(),
            )
            if shape != (SAMPLE_RATE, 1, 2):
                raise ClipProblem(f"expected 16 kHz mono 16 bit audio, got {shape}")
            return reader.readframes(reader.getnframes())
    except (wave.Error, EOFError) as error:
        raise ClipProblem(f"not a WAV file: {error!r}") from error


def wav_of(pcm: bytes) -> bytes:
    """Wrap raw 16 kHz mono 16 bit samples as a WAV file."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(SAMPLE_RATE)
        writer.writeframes(pcm)
    return buffer.getvalue()


def silence(seconds: float) -> bytes:
    """Raw samples of digital silence."""
    return b"\x00\x00" * round(seconds * SAMPLE_RATE)


def silent_wav(seconds: float) -> bytes:
    return wav_of(silence(seconds))


def join(
    clips: list[tuple[bytes, str]],
    gap_seconds: float = GAP_SECONDS,
    total_seconds: float | None = None,
) -> JoinedClip:
    """Join (wav, reference) clips with silence between them.

    With `total_seconds`, the clips repeat in order until the result is that
    long. The last utterance is left out rather than cut, and silence fills
    the rest, so every utterance in the result is whole.
    """
    parts: list[bytes] = []
    utterances: list[Utterance] = []
    position = 0.0
    index = 0
    while True:
        if total_seconds is None and index == len(clips):
            break
        wav, reference = clips[index % len(clips)]
        pcm = pcm_of(wav)
        length = len(pcm) / 2 / SAMPLE_RATE
        if total_seconds is not None and position + length > total_seconds:
            break
        parts.append(pcm)
        utterances.append(Utterance(position, position + length, reference))
        position += length
        index += 1
        is_last = total_seconds is None and index == len(clips)
        if not is_last:
            pause = gap_seconds
            if total_seconds is not None:
                pause = min(pause, total_seconds - position)
            parts.append(silence(pause))
            position += pause
    if total_seconds is not None and position < total_seconds:
        parts.append(silence(total_seconds - position))
    pcm = b"".join(parts)
    return JoinedClip(wav_of(pcm), len(pcm) / 2 / SAMPLE_RATE, tuple(utterances))


def fetch_all() -> list[tuple[bytes, str]]:
    return [(fetch(clip), clip.reference) for clip in SPEECH_CLIPS]


def main() -> int:
    try:
        joined = join(fetch_all())
    except ClipProblem as problem:
        print(f"FAILED: {problem}")
        return 1
    Path("two_utterances.wav").write_bytes(joined.wav)
    Path("silence.wav").write_bytes(silent_wav(5.0))
    print(f"Wrote two_utterances.wav ({joined.duration:.2f} seconds):")
    for utterance in joined.utterances:
        print(
            f"  {utterance.start:6.2f} to {utterance.end:6.2f}  {utterance.reference}"
        )
    print("Wrote silence.wav (5.00 seconds of silence).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
