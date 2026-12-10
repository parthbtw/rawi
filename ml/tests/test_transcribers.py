import base64
import io
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile

from rawi_bakeoff.audio import TARGET_RATE
from rawi_bakeoff.config import MODELS
from rawi_bakeoff.transcribers import (
    FakeTranscriber,
    GeminiTranscriber,
    MissingSecretError,
    OpenAITranscriber,
    Transcriber,
    build_transcriber,
)

CLIP = np.zeros(TARGET_RATE // 4, dtype=np.float32)


def _is_16k_mono_wav(data: bytes) -> bool:
    info = soundfile.info(io.BytesIO(data))
    return (info.format, info.samplerate, info.channels) == ("WAV", TARGET_RATE, 1)


class FakeOpenAI:
    """Stands in for the OpenAI client and records each request."""

    def __init__(self, failures: int = 0) -> None:
        self.calls: list[dict] = []
        self.failures = failures
        self.audio = SimpleNamespace(
            transcriptions=SimpleNamespace(create=self._create)
        )

    def _create(self, **request):
        self.calls.append(request)
        if len(self.calls) <= self.failures:
            raise RuntimeError("rate limited")
        return SimpleNamespace(text="  هلا والله  ")


class FakeGemini:
    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.interactions = SimpleNamespace(create=self._create)

    def _create(self, **request):
        self.calls.append(request)
        return SimpleNamespace(output_text="مرحبا\n")


def test_openai_request_follows_the_documented_shape():
    client = FakeOpenAI()
    transcriber = OpenAITranscriber(MODELS["openai-gpt-transcribe"], client=client)
    assert transcriber.transcribe([CLIP]) == [transcriber.transcribe([CLIP])[0]]
    request = client.calls[0]
    assert request["model"] == "gpt-transcribe"
    # gpt-transcribe takes `languages`, and rejects the older `language`.
    assert request["extra_body"] == {"languages": ["ar", "en"]}
    assert "language" not in request
    name, data, mime = request["file"]
    assert (name, mime) == ("clip.wav", "audio/wav")
    assert _is_16k_mono_wav(data)


def test_openai_output_is_trimmed_and_kept_in_order():
    client = FakeOpenAI()
    transcriber = OpenAITranscriber(MODELS["openai-gpt-transcribe"], client=client)
    outputs = transcriber.transcribe([CLIP, CLIP, CLIP])
    assert [output.text for output in outputs] == ["هلا والله"] * 3
    assert all(output.error is None for output in outputs)


def test_api_calls_are_retried_with_growing_waits():
    client = FakeOpenAI(failures=2)
    waits: list[float] = []
    transcriber = OpenAITranscriber(
        MODELS["openai-gpt-transcribe"], client=client, sleep=waits.append
    )
    (output,) = transcriber.transcribe([CLIP])
    assert output.text == "هلا والله"
    assert len(client.calls) == 3
    assert waits == [2.0, 4.0]


def test_an_api_call_that_keeps_failing_becomes_an_error_not_a_crash():
    client = FakeOpenAI(failures=99)
    waits: list[float] = []
    transcriber = OpenAITranscriber(
        MODELS["openai-gpt-transcribe"], client=client, sleep=waits.append
    )
    (output,) = transcriber.transcribe([CLIP])
    assert output.text == ""
    assert output.error == "RuntimeError: rate limited"
    assert len(client.calls) == transcriber.attempts == 5
    assert waits == [2.0, 4.0, 8.0, 16.0]


def test_gemini_request_sends_the_clip_inline_with_no_language_hint():
    client = FakeGemini()
    transcriber = GeminiTranscriber(MODELS["gemini-3.5-transcribe"], client=client)
    (output,) = transcriber.transcribe([CLIP])
    assert output.text == "مرحبا"
    request = client.calls[0]
    assert request["model"] == "gemini-3.5-transcribe"
    # No generation_config: the model detects the language itself.
    assert set(request) == {"model", "input"}
    (part,) = request["input"]
    assert (part["type"], part["mime_type"]) == ("audio", "audio/wav")
    assert _is_16k_mono_wav(base64.b64decode(part["data"]))


@pytest.mark.parametrize(
    ("key", "secret"),
    [
        ("openai-gpt-transcribe", "OPENAI_API_KEY"),
        ("gemini-3.5-transcribe", "GEMINI_API_KEY"),
        ("cohere-transcribe-arabic", "HF_TOKEN"),
    ],
)
def test_a_model_without_its_key_is_refused_before_anything_loads(
    monkeypatch, key, secret
):
    monkeypatch.delenv(secret, raising=False)
    with pytest.raises(MissingSecretError, match=f"{secret} is not set"):
        build_transcriber(MODELS[key])


def test_build_transcriber_returns_the_fake_for_dry_runs():
    assert isinstance(build_transcriber(MODELS["fake"]), FakeTranscriber)


def test_a_batch_that_fails_is_retried_one_clip_at_a_time():
    class Fussy(Transcriber):
        def _transcribe_batch(self, audio):
            if len(audio) > 1 or len(audio[0]) == 3:
                raise MemoryError("out of memory")
            return [f" clip of {len(audio[0])} "]

    transcriber = Fussy(MODELS["fake"])
    outputs = transcriber.transcribe([np.zeros(2), np.zeros(3), np.zeros(4)])
    assert [output.text for output in outputs] == ["clip of 2", "", "clip of 4"]
    assert outputs[1].error == "MemoryError: out of memory"


class StatusError(Exception):
    """Shaped like the API clients' errors, which carry the HTTP status."""

    def __init__(self, message: str, **attributes) -> None:
        super().__init__(message)
        for name, value in attributes.items():
            setattr(self, name, value)


class AlwaysFails:
    """A client whose every call raises the same error."""

    def __init__(self, error: Exception) -> None:
        self.calls = 0
        self.error = error
        create = SimpleNamespace(create=self._create)
        self.audio = SimpleNamespace(transcriptions=create)
        self.interactions = create

    def _create(self, **_request):
        self.calls += 1
        raise self.error


@pytest.mark.parametrize("status", [400, 401, 403, 404])
def test_an_error_that_cannot_succeed_is_not_retried(status):
    # The OpenAI client names the HTTP status `status_code`.
    client = AlwaysFails(StatusError("bad key", status_code=status))
    waits: list[float] = []
    transcriber = OpenAITranscriber(
        MODELS["openai-gpt-transcribe"], client=client, sleep=waits.append
    )
    (output,) = transcriber.transcribe([CLIP])
    assert output.error == "StatusError: bad key"
    assert client.calls == 1
    assert waits == []


def test_a_gemini_error_that_cannot_succeed_is_not_retried():
    # The Gemini client names the HTTP status `code`.
    client = AlwaysFails(StatusError("invalid argument", code=400))
    waits: list[float] = []
    transcriber = GeminiTranscriber(
        MODELS["gemini-3.5-transcribe"], client=client, sleep=waits.append
    )
    (output,) = transcriber.transcribe([CLIP])
    assert output.error == "StatusError: invalid argument"
    assert (client.calls, waits) == (1, [])


@pytest.mark.parametrize("status", [429, 500, 503])
def test_rate_limits_and_server_errors_are_still_retried(status):
    client = AlwaysFails(StatusError("try later", status_code=status))
    waits: list[float] = []
    transcriber = OpenAITranscriber(
        MODELS["openai-gpt-transcribe"], client=client, sleep=waits.append
    )
    transcriber.transcribe([CLIP])
    assert client.calls == 5
    assert waits == [2.0, 4.0, 8.0, 16.0]
