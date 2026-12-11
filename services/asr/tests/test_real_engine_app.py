"""The endpoints with a real engine selected. See fakes.py for the model."""

from __future__ import annotations

import logging

import numpy as np
import pytest
from conftest import WEB_ORIGIN
from fakes import MODEL_ID, NEW_REVISION, SENTENCES, FakeBackend, FakeHub, fake_engine
from fastapi.testclient import TestClient
from samples import hiss, quiet, tone, wav_clip, wav_of
from starlette.websockets import WebSocketDisconnect

from rawi_asr.app import create_app
from rawi_asr.config import Settings
from rawi_asr.stub import SCRIPT

START = {"type": "start", "sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1}
TWO_UTTERANCES = wav_of(
    np.concatenate([quiet(1.0), tone(3.0), quiet(2.0), tone(4.0), quiet(0.5)])
)


@pytest.fixture
def backend() -> FakeBackend:
    return FakeBackend()


@pytest.fixture
def real_client(tmp_path, backend) -> TestClient:
    settings = Settings(
        model_id=MODEL_ID, model_revision=NEW_REVISION, allowed_origins=(WEB_ORIGIN,)
    )
    engine = fake_engine(FakeHub(tmp_path), backend=backend)
    return TestClient(create_app(settings, engine=engine))


def post_clip(client: TestClient, data: bytes):
    return client.post("/transcribe", files={"audio": ("clip", data, "audio/wav")})


def test_health_reports_model_revision_and_no_streaming(real_client):
    response = real_client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "model_id": MODEL_ID,
        "model_revision": NEW_REVISION,
        "streaming": False,
    }


def test_two_utterances_come_back_as_timed_lines(real_client):
    response = post_clip(real_client, TWO_UTTERANCES)

    assert response.status_code == 200
    body = response.json()
    assert body["model_id"] == MODEL_ID
    assert body["language"] == "ar"
    assert body["duration"] == 10.5
    first, second = body["segments"]
    assert (first["id"], first["text"]) == (0, SENTENCES[0])
    assert (second["id"], second["text"]) == (1, SENTENCES[1])
    assert first["start"] == pytest.approx(1.0, abs=0.2)
    assert first["end"] == pytest.approx(4.0, abs=0.2)
    assert second["start"] == pytest.approx(6.0, abs=0.2)
    assert second["end"] == pytest.approx(10.0, abs=0.2)


@pytest.mark.parametrize("clip", [wav_clip(5.0), wav_of(hiss(5.0))])
def test_a_clip_without_speech_returns_no_lines(real_client, backend, clip):
    response = post_clip(real_client, clip)
    assert response.status_code == 200
    assert response.json()["segments"] == []
    assert response.json()["duration"] == 5.0
    assert backend.word_calls == 0


def test_no_answer_ever_carries_stub_captions(real_client):
    text = post_clip(real_client, TWO_UTTERANCES).text
    assert not any(sentence in text for sentence in SCRIPT)


def test_stream_says_live_captions_are_unavailable(real_client):
    with real_client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        message = websocket.receive_json()
        with pytest.raises(WebSocketDisconnect) as closed:
            websocket.receive_json()

    assert set(message) == {"type", "code", "message"}
    assert message["type"] == "error"
    assert message["code"] == "streaming_unavailable"
    assert MODEL_ID in message["message"]
    assert closed.value.code == 1008


def test_stream_still_checks_the_start_message_first(real_client):
    with real_client.websocket_connect("/stream") as websocket:
        websocket.send_json({"type": "hello"})
        assert websocket.receive_json()["code"] == "invalid_request"


def test_stream_from_another_origin_is_still_refused(real_client):
    with (
        pytest.raises(WebSocketDisconnect),
        real_client.websocket_connect(
            "/stream", headers={"origin": "https://evil.example"}
        ),
    ):
        pass


def test_upload_limits_still_apply(real_client):
    assert post_clip(real_client, b"").status_code == 400
    assert post_clip(real_client, b"not audio").status_code == 415
    assert post_clip(real_client, wav_clip(301.0)).status_code == 422


def test_a_failing_model_is_an_internal_error_without_details(tmp_path):
    class Broken(FakeBackend):
        def words(self, samples):
            raise RuntimeError("CUDA out of memory, secret detail")

    engine = fake_engine(FakeHub(tmp_path), backend=Broken())
    client = TestClient(
        create_app(
            Settings(model_id=MODEL_ID, allowed_origins=(WEB_ORIGIN,)), engine=engine
        )
    )
    response = client.post(
        "/transcribe",
        files={"audio": ("clip", TWO_UTTERANCES, "audio/wav")},
        headers={"origin": WEB_ORIGIN},
    )
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    assert "secret detail" not in response.text
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN


@pytest.fixture
def quiet_package_log():
    """Put the package logger back to Python's defaults for one test."""
    package_log = logging.getLogger("rawi_asr")
    handlers, level = package_log.handlers[:], package_log.level
    package_log.handlers.clear()
    package_log.setLevel(logging.NOTSET)
    yield
    package_log.handlers[:] = handlers
    package_log.setLevel(level)


def test_the_service_log_shows_the_revision_and_every_clip(
    tmp_path, quiet_package_log, capfd
):
    # Nothing here sets a log level, as under uvicorn and on Modal. The
    # service must make its own lines appear.
    settings = Settings(model_id=MODEL_ID, model_revision=NEW_REVISION)
    engine = fake_engine(FakeHub(tmp_path))
    assert "Loaded" not in capfd.readouterr().err

    client = TestClient(create_app(settings, engine=engine))
    post_clip(client, TWO_UTTERANCES)
    post_clip(client, TWO_UTTERANCES)

    lines = [line for line in capfd.readouterr().err.splitlines() if "rawi_asr" in line]
    clip_lines = [line for line in lines if "Transcribed 10.5 s of audio" in line]
    assert len(clip_lines) == 2
    assert "share of words inside speech regions 1.00" in clip_lines[0]
    assert " INFO rawi_asr.hf_engine: " in clip_lines[0]
    post_clip(client, wav_clip(5.0))
    assert "No speech found in 5.0 s of audio" in capfd.readouterr().err
    # No transcript text reaches the log.
    assert not any(sentence in line for line in lines for sentence in SENTENCES)


def test_the_load_is_logged_when_the_app_builds_the_engine(quiet_package_log, capfd):
    create_app(Settings(model_id="not-a-real-model"))
    assert "The model is unavailable" in capfd.readouterr().err


def test_building_the_app_twice_does_not_double_the_log_lines(
    tmp_path, quiet_package_log, capfd
):
    engine = fake_engine(FakeHub(tmp_path))
    settings = Settings(model_id=MODEL_ID, model_revision=NEW_REVISION)
    create_app(settings, engine=engine)
    client = TestClient(create_app(settings, engine=engine))
    capfd.readouterr()
    post_clip(client, TWO_UTTERANCES)
    assert capfd.readouterr().err.count("Transcribed 10.5 s of audio") == 1
