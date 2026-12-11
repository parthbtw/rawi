"""Text to speech clients. Each turns one sentence and one voice into a WAV file.

The real client calls Azure Speech over its REST API with the key in the
`AZURE_SPEECH_KEY` environment variable. The key is sent only in a request
header and is never printed or saved. The fake client makes a quiet tone, so
tests and dry runs need no key and no network.
"""

from __future__ import annotations

import http.client
import io
import os
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from xml.sax.saxutils import escape, quoteattr

import numpy as np
import soundfile

KEY_NAME = "AZURE_SPEECH_KEY"
REGION_NAME = "AZURE_SPEECH_REGION"
OUTPUT_FORMAT = "riff-24khz-16bit-mono-pcm"
SAMPLE_RATE = 24_000
# The free tier allows 20 requests a minute. Staying under it avoids refusals.
DEFAULT_REQUESTS_PER_MINUTE = 18
# Statuses that a second try cannot fix: a bad request, a bad key, a key
# without permission, no such address.
NO_RETRY_STATUSES = frozenset({400, 401, 403, 404})
ATTEMPTS = 5


class SynthesisError(RuntimeError):
    """One sentence could not be spoken."""


class SetupError(RuntimeError):
    """The client cannot work at all: a missing or refused key, a bad region."""


def ssml(text: str, voice: str) -> str:
    """The request body: one sentence, one voice, nothing else."""
    locale = "-".join(voice.split("-")[:2])
    return (
        f'<speak version="1.0" xml:lang={quoteattr(locale)}>'
        f"<voice name={quoteattr(voice)}>{escape(text)}</voice></speak>"
    )


def wav_seconds(data: bytes) -> float:
    """Length of a WAV file held in memory. Raises if it is not audio."""
    info = soundfile.info(io.BytesIO(data))
    if info.frames <= 0:
        raise ValueError("the audio is empty")
    return info.frames / info.samplerate


class Synthesizer:
    name = "base"

    def synthesize(self, text: str, voice: str) -> bytes:
        raise NotImplementedError


class FakeSynthesizer(Synthesizer):
    """A quiet tone whose length follows the sentence. For tests and dry runs."""

    name = "fake"

    def synthesize(self, text: str, voice: str) -> bytes:
        seconds = 0.2 + 0.02 * len(text)
        pitch = 180 + sum(voice.encode("utf-8")) % 120
        time_axis = (
            np.arange(int(seconds * SAMPLE_RATE), dtype=np.float32) / SAMPLE_RATE
        )
        samples = (0.1 * np.sin(2 * np.pi * pitch * time_axis)).astype(np.float32)
        buffer = io.BytesIO()
        soundfile.write(buffer, samples, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        return buffer.getvalue()


class AzureSynthesizer(Synthesizer):
    """Azure Speech, standard neural voices, through the REST API."""

    name = "azure"

    def __init__(
        self,
        key: str | None = None,
        region: str | None = None,
        *,
        requests_per_minute: float = DEFAULT_REQUESTS_PER_MINUTE,
        opener: Callable[..., object] = urllib.request.urlopen,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        key = (key or os.environ.get(KEY_NAME) or "").strip()
        region = (region or os.environ.get(REGION_NAME) or "").strip().lower()
        if not key:
            raise SetupError(f"the secret {KEY_NAME} is not set")
        if not region or not region.replace("-", "").isalnum():
            raise SetupError(
                f"the secret {REGION_NAME} is not set, or is not a region name "
                "such as uaenorth"
            )
        self._key = key
        self._url = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
        self._gap = 60.0 / requests_per_minute if requests_per_minute > 0 else 0.0
        self._opener = opener
        self._sleep = sleep
        self._clock = clock
        self._last_request: float | None = None

    def _wait_for_turn(self) -> None:
        if self._last_request is not None:
            remaining = self._gap - (self._clock() - self._last_request)
            if remaining > 0:
                self._sleep(remaining)
        self._last_request = self._clock()

    def _request(self, text: str, voice: str) -> bytes:
        request = urllib.request.Request(
            self._url,
            data=ssml(text, voice).encode("utf-8"),
            method="POST",
            headers={
                "Ocp-Apim-Subscription-Key": self._key,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
                "User-Agent": "rawi-heritage",
            },
        )
        with self._opener(request, timeout=60) as response:
            return response.read()

    def synthesize(self, text: str, voice: str) -> bytes:
        last = "no attempt was made"
        for attempt in range(ATTEMPTS):
            self._wait_for_turn()
            try:
                data = self._request(text, voice)
                wav_seconds(data)
                return data
            except urllib.error.HTTPError as error:
                last = f"HTTP {error.code} {error.reason}"
                if error.code in (401, 403):
                    raise SetupError(
                        f"Azure refused the key ({last}). Check {KEY_NAME} and "
                        f"that {REGION_NAME} is the region of the Speech resource."
                    ) from None
                if error.code in NO_RETRY_STATUSES:
                    break
            except urllib.error.URLError as error:
                last = f"could not reach Azure: {error.reason}"
            except (OSError, http.client.HTTPException) as error:
                # The connection was made, then stalled or broke while the
                # audio was being read. That is not a URLError.
                detail = str(error) or type(error).__name__
                last = f"the answer from Azure was cut short: {detail}"
            except (ValueError, RuntimeError) as error:
                last = f"Azure did not return audio: {error}"
            if attempt + 1 < ATTEMPTS:
                self._sleep(min(2.0 * 2**attempt, 30.0))
        raise SynthesisError(last)


def build_synthesizer(provider: str, *, requests_per_minute: float) -> Synthesizer:
    if provider == "fake":
        return FakeSynthesizer()
    if provider == "azure":
        return AzureSynthesizer(requests_per_minute=requests_per_minute)
    raise ValueError(f"unknown provider: {provider}. Choose azure or fake.")
