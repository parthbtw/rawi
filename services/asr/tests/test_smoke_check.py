"""Runs the smoke check against a real local server.

This is the same script the deploy workflow points at the live service, so
it is tested over real HTTP and a real WebSocket, not the in process client.
"""

from __future__ import annotations

import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from types import SimpleNamespace

import httpx2
import numpy as np
import pytest
import uvicorn
from fakes import (
    MODEL_ID,
    NEW_REVISION,
    OLD_REVISION,
    SENTENCES,
    FakeBackend,
    FakeHub,
    fake_engine,
    fake_settings,
)
from samples import tone, wav_of

import check_clips
import smoke_check
from rawi_asr.app import create_app
from rawi_asr.config import Settings
from rawi_asr.engines import Engine
from rawi_asr.lines import Line
from rawi_asr.stub import StubEngine


@contextmanager
def serve(settings: Settings, engine: Engine | None = None) -> Iterator[str]:
    """Serve the app on a free local port and yield its base URL."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    config = uvicorn.Config(
        create_app(settings, engine=engine),
        host="127.0.0.1",
        port=port,
        log_level="warning",
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started:
        assert time.monotonic() < deadline, "the test server did not start"
        time.sleep(0.02)
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(timeout=10)


@pytest.fixture(autouse=True)
def no_proxy(monkeypatch):
    # The check must reach the local test server directly.
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.lower(), raising=False)


@pytest.fixture(autouse=True)
def pretend_speech(monkeypatch):
    """Two tone bursts stand in for the two real sentences.

    The fake model hears SENTENCES in them, so those are what was "said".
    Nothing is downloaded.
    """
    clips = [
        (wav_of(tone(3.0)), SENTENCES[0]),
        (wav_of(tone(5.0)), SENTENCES[1]),
    ]
    monkeypatch.setattr(check_clips, "fetch_all", lambda: clips)


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    """A service that answers wrongly is not asked again, unless a test says so."""
    monkeypatch.setattr(smoke_check, "HEALTH_LIMIT_SECONDS", 0.0)


@pytest.fixture
def hub(tmp_path) -> FakeHub:
    return FakeHub(tmp_path)


def run_check(engine: Engine, *arguments: str) -> int:
    with serve(fake_settings(), engine) as url:
        return smoke_check.main([url, *arguments])


def test_smoke_check_passes_against_the_stub(capsys):
    with serve(Settings(model_id="stub")) as url:
        assert smoke_check.main([url]) == 0

    output = capsys.readouterr().out
    assert (
        "GET /health: ok, model_id is stub, model_revision is None, "
        "streaming is true" in output
    )
    assert "a silent 3.0 second clip came back with segment count 1" in output
    assert "real speech" not in output
    assert "WebSocket /stream: ok, 5 caption messages, 1 of them final" in output
    assert "All checks passed." in output


def test_smoke_check_passes_when_the_stub_was_intended(capsys):
    with serve(Settings(model_id="stub")) as url:
        assert smoke_check.main([url, "--expect-model-id", "stub"]) == 0
    assert "The model and revision are the ones intended." in capsys.readouterr().out


def test_smoke_check_fails_when_the_model_is_unavailable(monkeypatch, capsys):
    # A service that says its model did not load is not asked again.
    monkeypatch.setattr(smoke_check, "HEALTH_LIMIT_SECONDS", 600.0)
    monkeypatch.setattr(smoke_check, "HEALTH_WAIT_SECONDS", 30.0)
    with serve(Settings(model_id="not-a-real-model")) as url:
        assert smoke_check.main([url]) == 1

    output = capsys.readouterr().out
    assert "FAILED: GET /health answered 503" in output
    assert "model_unavailable" in output
    assert "All checks passed." not in output


def test_smoke_check_fails_when_nothing_is_listening(monkeypatch, capsys):
    monkeypatch.setattr(smoke_check, "HEALTH_LIMIT_SECONDS", 0.05)
    monkeypatch.setattr(smoke_check, "HEALTH_WAIT_SECONDS", 0.01)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    assert smoke_check.main([f"http://127.0.0.1:{port}"]) == 1
    assert "FAILED: GET /health failed" in capsys.readouterr().out


def test_smoke_check_needs_a_url(capsys):
    assert smoke_check.main([]) == 2
    assert "Usage" in capsys.readouterr().out


def test_smoke_check_passes_against_a_real_engine(hub, capsys):
    assert (
        run_check(
            fake_engine(hub),
            "--expect-model-id",
            MODEL_ID,
            "--expect-revision",
            NEW_REVISION,
        )
        == 0
    )

    output = capsys.readouterr().out
    assert f"model_id is {MODEL_ID}, model_revision is {NEW_REVISION}" in output
    assert "streaming is false" in output
    assert "The model and revision are the ones intended." in output
    assert "a silent 3.0 second clip came back with segment count 0" in output
    assert "POST /transcribe with real speech: ok, a 10.0 second clip" in output
    assert "with 2 lines" in output
    assert SENTENCES[0] in output
    assert SENTENCES[1] in output
    assert "refused with streaming_unavailable and close code 1008" in output
    assert "All checks passed." in output


def test_an_older_revision_of_the_same_repo_fails_the_check(hub, capsys):
    # The service loaded OLD_REVISION of the repo. The deploy meant
    # NEW_REVISION of the same repo. Everything else about the service is
    # fine, and the check must still fail.
    engine = fake_engine(hub, OLD_REVISION)
    assert (
        run_check(
            engine, "--expect-model-id", MODEL_ID, "--expect-revision", NEW_REVISION
        )
        == 1
    )

    output = capsys.readouterr().out
    assert f"FAILED: the service reports model_revision {OLD_REVISION!r}" in output
    assert f"but {NEW_REVISION!r} was intended" in output
    assert "All checks passed." not in output
    # The same service passes when the old revision is the intended one.
    assert (
        run_check(
            engine, "--expect-model-id", MODEL_ID, "--expect-revision", OLD_REVISION
        )
        == 0
    )


def test_another_model_than_intended_fails_the_check(hub, capsys):
    assert (
        run_check(
            fake_engine(hub),
            "--expect-model-id",
            "CohereLabs/cohere-transcribe-2.0",
            "--expect-revision",
            NEW_REVISION,
        )
        == 1
    )
    output = capsys.readouterr().out
    assert f"FAILED: the service reports model_id {MODEL_ID!r}" in output


def test_the_stub_fails_the_check_when_a_real_model_was_intended(capsys):
    with serve(Settings(model_id="stub")) as url:
        assert smoke_check.main([url, "--expect-model-id", MODEL_ID]) == 1
    assert "FAILED: the service reports model_id 'stub'" in capsys.readouterr().out


class Pretender(StubEngine):
    """The stub answering under a real model's name."""

    model_id = MODEL_ID
    model_revision = NEW_REVISION


def test_stub_captions_under_a_real_name_fail_the_check(capsys):
    assert run_check(Pretender()) == 1
    output = capsys.readouterr().out
    assert "FAILED: a silent clip came back with lines from a real model" in output


class Scripted:
    """A real engine with whatever `transcribe` a test gives it."""

    model_id = MODEL_ID
    model_revision = NEW_REVISION
    streaming = False

    def __init__(self, lines: list[Line]) -> None:
        self._lines = lines

    def transcribe(self, audio) -> list[Line]:
        return self._lines if np.any(audio.samples) else []

    def open_stream(self):
        raise AssertionError("never called when streaming is false")


BOTH = f"{SENTENCES[0]} {SENTENCES[1]}"


def test_one_line_for_the_whole_clip_fails_the_check(capsys):
    assert run_check(Scripted([Line(0.0, 10.0, BOTH)])) == 1
    assert "does not match when it was spoken" in capsys.readouterr().out


def test_a_line_across_the_silence_fails_the_check(capsys):
    lines = [Line(0.1, 2.0, SENTENCES[0]), Line(2.0, 9.9, SENTENCES[1])]
    assert run_check(Scripted(lines)) == 1
    assert "does not match when it was spoken" in capsys.readouterr().out


def test_lines_at_the_wrong_times_fail_the_check(capsys):
    # The right words, each a few seconds late.
    lines = [Line(3.5, 4.9, SENTENCES[0]), Line(5.0, 9.9, SENTENCES[1])]
    assert run_check(Scripted(lines)) == 1
    assert "does not match when it was spoken" in capsys.readouterr().out


def test_a_missing_sentence_fails_the_check(capsys):
    assert run_check(Scripted([Line(0.1, 2.9, SENTENCES[0])])) == 1
    assert (
        "FAILED: no line for the sentence at 5.00 to 10.00" in capsys.readouterr().out
    )


def test_the_wrong_words_fail_the_check(capsys):
    lines = [Line(0.1, 2.9, SENTENCES[0]), Line(5.1, 9.9, "كلام آخر لا علاقة له")]
    assert run_check(Scripted(lines)) == 1
    assert "the text is too far from what was said" in capsys.readouterr().out


def test_small_differences_in_the_words_pass_the_check(hub):
    # One word in seven differs, as it might between two good models.
    changed = SENTENCES[1].replace("قليلا", "شوي")
    backend = FakeBackend([SENTENCES[0], changed])
    assert run_check(fake_engine(hub, backend=backend)) == 0


def test_a_whole_sentence_in_one_long_line_fails_the_check(monkeypatch, capsys):
    clips = [(wav_of(tone(3.0)), SENTENCES[0]), (wav_of(tone(20.0)), SENTENCES[1])]
    monkeypatch.setattr(check_clips, "fetch_all", lambda: clips)
    lines = [Line(0.1, 2.9, SENTENCES[0]), Line(5.1, 24.9, SENTENCES[1])]
    assert run_check(Scripted(lines)) == 1
    assert "one line covers more than 15 seconds" in capsys.readouterr().out


def test_a_clip_that_cannot_be_fetched_fails_the_check(hub, monkeypatch, capsys):
    def no_network():
        raise check_clips.ClipProblem("could not download")

    monkeypatch.setattr(check_clips, "fetch_all", no_network)
    assert run_check(fake_engine(hub)) == 1
    assert "the real speech clip could not be built" in capsys.readouterr().out


def test_live_captions_under_a_real_name_fail_the_check(hub, capsys):
    # A service that says streaming is false but still answers /stream
    # with captions is sending something the model did not produce.
    engine = fake_engine(hub)
    stub = StubEngine()

    class Leaky:
        model_id = engine.model_id
        model_revision = engine.model_revision
        transcribe = staticmethod(engine.transcribe)
        open_stream = staticmethod(stub.open_stream)

        @property
        def streaming(self) -> bool:
            # False for GET /health, true when /stream asks.
            self.asked = getattr(self, "asked", 0) + 1
            return self.asked > 1

    assert run_check(Leaky()) == 1
    assert "should answer with one streaming_unavailable error" in (
        capsys.readouterr().out
    )


def test_text_match_ignores_marks_punctuation_and_letter_variants():
    said = check_clips.SPEECH_CLIPS[0].reference
    heard = (
        "لا تجعل القماش يصبح ساخنا اكثر من اللازم، "
        "مما قد يؤدي الى انكماشه او احتراقه في اسوا الحالات."
    )
    assert smoke_check.text_match(said, heard) == 1.0
    assert smoke_check.text_match(said, "كلام آخر تماما") < 0.2
    assert smoke_check.text_match(said, "") == 0.0


class AnswersInTurn:
    """Stands in for the HTTP client: one prepared /health answer per call."""

    def __init__(self, *answers: httpx2.Response | Exception) -> None:
        self.answers = list(answers)
        self.calls = 0

    def get(self, path: str) -> httpx2.Response:
        assert path == "/health"
        answer = self.answers[min(self.calls, len(self.answers) - 1)]
        self.calls += 1
        if isinstance(answer, Exception):
            raise answer
        return answer


def health_answer(model_id: str, revision: str | None, streaming: bool):
    return httpx2.Response(
        200,
        json={
            "status": "ok",
            "model_id": model_id,
            "model_revision": revision,
            "streaming": streaming,
        },
    )


OLD_SHAPE = httpx2.Response(200, json={"status": "ok", "model_id": "stub"})
NO_REVISION = httpx2.Response(
    200, json={"status": "ok", "model_id": MODEL_ID, "streaming": False}
)
NOT_JSON = httpx2.Response(200, text="<html>starting</html>")
OLD_STUB = health_answer("stub", None, True)
OLD_MODEL = health_answer(MODEL_ID, OLD_REVISION, False)
NEW_MODEL = health_answer(MODEL_ID, NEW_REVISION, False)


@pytest.fixture
def clock(monkeypatch):
    """Time that only moves when the check sleeps."""

    class Clock:
        now = 0.0
        sleeps = 0

        def sleep(self, seconds: float) -> None:
            self.now += seconds
            self.sleeps += 1

    clock = Clock()
    monkeypatch.setattr(
        smoke_check,
        "time",
        SimpleNamespace(monotonic=lambda: clock.now, sleep=clock.sleep),
    )
    monkeypatch.setattr(smoke_check, "HEALTH_LIMIT_SECONDS", 600.0)
    monkeypatch.setattr(smoke_check, "HEALTH_WAIT_SECONDS", 5.0)
    return clock


@pytest.mark.parametrize(
    "before", [OLD_SHAPE, OLD_STUB, OLD_MODEL, NO_REVISION, NOT_JSON]
)
def test_the_check_waits_while_the_copy_from_before_the_deploy_answers(
    before, clock, capsys
):
    # Right after a deploy the old copy answers until the new one has
    # started. That is not a failure.
    client = AnswersInTurn(before, before, before, NEW_MODEL)

    health = smoke_check.check_health(client, MODEL_ID, NEW_REVISION)

    assert health["model_revision"] == NEW_REVISION
    assert client.calls == 4
    assert clock.sleeps == 3
    output = capsys.readouterr().out
    # The reason for the wait is said once, not on every attempt.
    assert output.count("Waiting for the service to answer as intended") == 1


def test_the_check_waits_while_nothing_answers(clock):
    client = AnswersInTurn(httpx2.ConnectError("refused"), NEW_MODEL)
    assert smoke_check.check_health(client, MODEL_ID, NEW_REVISION)["model_id"] == (
        MODEL_ID
    )
    assert clock.sleeps == 1


def test_the_wait_for_the_intended_model_has_a_time_limit(clock):
    client = AnswersInTurn(OLD_MODEL)

    with pytest.raises(smoke_check.CheckFailed) as caught:
        smoke_check.check_health(client, MODEL_ID, NEW_REVISION)

    message = str(caught.value)
    assert f"the service reports model_revision {OLD_REVISION!r}" in message
    assert "still so after" in message
    assert clock.now <= 600.0
    assert clock.now >= 590.0


def test_a_service_that_answers_as_intended_is_asked_once(clock):
    client = AnswersInTurn(NEW_MODEL)
    smoke_check.check_health(client, MODEL_ID, NEW_REVISION)
    assert client.calls == 1
    assert clock.sleeps == 0


def test_a_model_that_did_not_load_ends_the_wait_at_once(clock):
    unavailable = httpx2.Response(
        503, json={"error": {"code": "model_unavailable", "message": "no"}}
    )
    client = AnswersInTurn(OLD_STUB, unavailable, NEW_MODEL)

    with pytest.raises(smoke_check.CheckFailed, match="model_unavailable"):
        smoke_check.check_health(client, MODEL_ID, NEW_REVISION)
    assert client.calls == 2
