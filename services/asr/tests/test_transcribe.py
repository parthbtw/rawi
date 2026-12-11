"""GET /health and POST /transcribe against docs/contract.md."""

from __future__ import annotations

import asyncio

import pytest
from conftest import WEB_ORIGIN
from fastapi import Request
from fastapi.testclient import TestClient
from samples import encoded_clip, wav_clip

from rawi_asr import app as app_module
from rawi_asr.app import create_app
from rawi_asr.config import MAX_FILE_BYTES
from rawi_asr.errors import ErrorCode, ServiceError
from rawi_asr.stub import SCRIPT


def post_clip(client: TestClient, data: bytes, content_type: str = "audio/wav"):
    return client.post("/transcribe", files={"audio": ("clip", data, content_type)})


def assert_error(response, status: int, code: str) -> None:
    """The response has the contract's error body and nothing else."""
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"error"}
    assert set(body["error"]) == {"code", "message"}
    assert body["error"]["code"] == code
    assert isinstance(body["error"]["message"], str)
    assert body["error"]["message"]


def test_health_reports_the_model(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "model_id": "stub",
        "model_revision": None,
        "streaming": True,
    }


def test_transcribe_returns_the_contract_shape(client):
    response = post_clip(client, wav_clip(6.4))

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/json"
    assert response.json() == {
        "model_id": "stub",
        "language": "ar",
        "duration": 6.4,
        "segments": [
            {"id": 0, "start": 0.3, "end": 2.3, "text": SCRIPT[0]},
            {"id": 1, "start": 2.65, "end": 5.85, "text": SCRIPT[1]},
        ],
    }


def test_transcribe_sends_arabic_as_utf8(client):
    response = post_clip(client, wav_clip(3.0))
    assert SCRIPT[0].encode("utf-8") in response.content


@pytest.mark.parametrize("seconds", [1.0, 12.5, 90.0, 300.0])
def test_segments_follow_the_contract_rules(client, seconds):
    body = post_clip(client, wav_clip(seconds)).json()

    assert body["duration"] == seconds
    segments = body["segments"]
    assert [segment["id"] for segment in segments] == list(range(len(segments)))
    previous_end = 0.0
    for segment in segments:
        assert set(segment) == {"id", "start", "end", "text"}
        assert isinstance(segment["id"], int)
        assert segment["text"]
        assert segment["end"] > segment["start"]
        assert segment["start"] >= previous_end
        previous_end = segment["end"]
    assert previous_end <= body["duration"]


def test_a_clip_with_no_room_for_speech_has_empty_segments(client):
    body = post_clip(client, wav_clip(0.5)).json()
    assert body["duration"] == 0.5
    assert body["segments"] == []


@pytest.mark.parametrize(
    ("content_type", "container_format", "codec", "sample_rate"),
    [
        ("audio/webm", "webm", "libopus", 48000),
        ("audio/ogg", "ogg", "libopus", 48000),
        ("audio/mpeg", "mp3", "libmp3lame", 44100),
        ("audio/mp4", "mp4", "aac", 44100),
        ("audio/flac", "flac", "flac", 16000),
    ],
)
def test_every_accepted_compressed_type_is_decoded(
    client, content_type, container_format, codec, sample_rate
):
    clip = encoded_clip(container_format, codec, 4.0, sample_rate)
    response = post_clip(client, clip, content_type)

    assert response.status_code == 200
    body = response.json()
    assert body["duration"] == pytest.approx(4.0, abs=0.1)
    assert body["segments"][0]["text"] == SCRIPT[0]


def test_x_wav_is_accepted(client):
    assert post_clip(client, wav_clip(1.0), "audio/x-wav").status_code == 200


def test_browser_style_type_with_codec_parameter_is_accepted(client):
    clip = encoded_clip("webm", "libopus", 2.0, 48000)
    response = post_clip(client, clip, "audio/webm;codecs=opus")
    assert response.status_code == 200


def test_missing_audio_field_is_invalid_request(client):
    response = client.post(
        "/transcribe", files={"file": ("clip", wav_clip(1.0), "audio/wav")}
    )
    assert_error(response, 400, "invalid_request")


def test_audio_sent_as_plain_text_field_is_invalid_request(client):
    response = client.post("/transcribe", files={"audio": (None, "not a file")})
    assert_error(response, 400, "invalid_request")


def test_empty_audio_file_is_invalid_request(client):
    assert_error(post_clip(client, b""), 400, "invalid_request")


def test_two_audio_files_are_invalid_request(client):
    clip = ("clip", wav_clip(1.0), "audio/wav")
    response = client.post("/transcribe", files=[("audio", clip), ("audio", clip)])
    assert_error(response, 400, "invalid_request")


def test_json_body_is_invalid_request(client):
    response = client.post("/transcribe", json={"audio": "abc"})
    assert_error(response, 400, "invalid_request")


def test_broken_multipart_body_is_invalid_request(client):
    response = client.post(
        "/transcribe",
        content=b"this is not multipart",
        headers={"content-type": "multipart/form-data"},
    )
    assert_error(response, 400, "invalid_request")


def test_file_at_the_size_limit_passes_the_size_check(client):
    # Not real audio, so it fails later as unsupported, not as too large.
    response = post_clip(client, b"\x00" * MAX_FILE_BYTES)
    assert_error(response, 415, "unsupported_audio")


def test_file_one_byte_over_the_limit_is_too_large(client):
    response = post_clip(client, b"\x00" * (MAX_FILE_BYTES + 1))
    assert_error(response, 413, "audio_too_large")


MULTIPART_HEAD = (
    b'--edge\r\ncontent-disposition: form-data; name="audio"; filename="clip"'
    b"\r\ncontent-type: audio/wav\r\n\r\n"
)
MULTIPART_TAIL = b"\r\n--edge--\r\n"
MEGABYTE = b"\x00" * (1024 * 1024)


def test_oversized_upload_without_a_declared_length_is_too_large(client):
    # A chunked upload has no content-length header to check up front.
    def body():
        yield MULTIPART_HEAD
        for _ in range(40):
            yield MEGABYTE
        yield MULTIPART_TAIL

    response = client.post(
        "/transcribe",
        content=body(),
        headers={"content-type": "multipart/form-data; boundary=edge"},
    )

    assert "content-length" not in response.request.headers
    assert_error(response, 413, "audio_too_large")


def test_upload_that_declares_too_many_bytes_is_refused_unread():
    async def receive() -> dict:
        raise AssertionError("the body should not be read")

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/transcribe",
        "query_string": b"",
        "headers": [
            (b"content-type", b"multipart/form-data; boundary=edge"),
            (b"content-length", str(60 * len(MEGABYTE)).encode()),
        ],
    }
    with pytest.raises(ServiceError) as raised:
        asyncio.run(app_module._read_audio_field(Request(scope, receive)))

    assert raised.value.code == ErrorCode.AUDIO_TOO_LARGE


def test_upload_is_cut_off_as_soon_as_it_passes_the_limit():
    # The service must stop reading once the body is over the limit, instead
    # of taking in the whole upload first. This feeds it 60 MB one megabyte
    # at a time and counts how many pieces it asks for.
    pieces = [MULTIPART_HEAD, *([MEGABYTE] * 60), MULTIPART_TAIL]
    pieces_read = 0

    async def receive() -> dict:
        nonlocal pieces_read
        piece = pieces[pieces_read]
        pieces_read += 1
        return {
            "type": "http.request",
            "body": piece,
            "more_body": pieces_read < len(pieces),
        }

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/transcribe",
        "query_string": b"",
        "headers": [(b"content-type", b"multipart/form-data; boundary=edge")],
    }
    with pytest.raises(ServiceError) as raised:
        asyncio.run(app_module._read_audio_field(Request(scope, receive)))

    assert raised.value.code == ErrorCode.AUDIO_TOO_LARGE
    megabytes_allowed = MAX_FILE_BYTES // len(MEGABYTE)
    assert pieces_read <= megabytes_allowed + 3


@pytest.mark.parametrize(
    "content_type", ["video/mp4", "text/plain", "application/octet-stream"]
)
def test_file_type_outside_the_list_is_unsupported(client, content_type):
    response = post_clip(client, wav_clip(1.0), content_type)
    assert_error(response, 415, "unsupported_audio")


def test_bytes_that_are_not_audio_are_unsupported(client):
    response = post_clip(client, b"these bytes are not audio at all" * 50)
    assert_error(response, 415, "unsupported_audio")


def test_truncated_wav_header_is_unsupported(client):
    assert_error(post_clip(client, wav_clip(1.0)[:20]), 415, "unsupported_audio")


def test_clip_of_exactly_300_seconds_is_accepted_at_any_sample_rate(client):
    # 15000 frames of 960 samples at 48 kHz are exactly 300 seconds. Added up
    # as floats they come to a hair over 300, which must not count as too long.
    clip = encoded_clip("flac", "flac", 300.0, 48000)
    response = post_clip(client, clip, "audio/flac")

    assert response.status_code == 200
    assert response.json()["duration"] == 300.0


def test_clip_one_frame_over_300_seconds_is_too_long(client):
    clip = encoded_clip("flac", "flac", 300.02, 48000)
    assert_error(post_clip(client, clip, "audio/flac"), 422, "audio_too_long")


def test_clip_longer_than_300_seconds_is_too_long(client):
    response = post_clip(client, wav_clip(300.5))
    assert_error(response, 422, "audio_too_long")
    assert "300" in response.json()["error"]["message"]


def test_long_compressed_clip_is_too_long(client):
    clip = encoded_clip("webm", "libopus", 301.0, 48000)
    assert_error(post_clip(client, clip, "audio/webm"), 422, "audio_too_long")


def test_a_model_that_cannot_load_is_model_unavailable(unavailable_client):
    health = unavailable_client.get("/health", headers={"origin": WEB_ORIGIN})
    assert_error(health, 503, "model_unavailable")
    assert health.headers["access-control-allow-origin"] == WEB_ORIGIN
    response = post_clip(unavailable_client, wav_clip(1.0))
    assert_error(response, 503, "model_unavailable")


def test_unexpected_failure_is_internal_error(client, monkeypatch):
    def explode(*_args, **_kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr(app_module, "decode_audio", explode)
    response = post_clip(client, wav_clip(1.0), "audio/wav")

    assert_error(response, 500, "internal_error")
    assert "boom" not in response.text


def test_a_request_that_fails_validation_uses_the_error_shape(settings):
    # No route validates its input through FastAPI yet. This adds one, to
    # prove that FastAPI's own 422 body can never leak out of the service.
    app = create_app(settings)

    @app.get("/double")
    async def double(number: int) -> int:
        return number * 2

    client = TestClient(app)
    assert client.get("/double", params={"number": "4"}).json() == 8
    response = client.get("/double", params={"number": "four"})
    assert_error(response, 400, "invalid_request")
    assert "detail" not in response.json()


def test_unknown_path_and_wrong_method_use_the_error_shape(client):
    assert_error(client.get("/nowhere"), 404, "invalid_request")
    assert_error(client.get("/transcribe"), 405, "invalid_request")


def test_settings_are_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("RAWI_MODEL_ID", "from-the-environment")
    monkeypatch.setenv("RAWI_ALLOWED_ORIGINS", WEB_ORIGIN)
    monkeypatch.delenv("RAWI_MODEL_REVISION", raising=False)
    client = TestClient(create_app())
    # The model named there cannot load, and the answer says which one.
    response = client.get("/health", headers={"origin": WEB_ORIGIN})
    assert_error(response, 503, "model_unavailable")
    assert "from-the-environment" in response.json()["error"]["message"]
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN


def test_allowed_origin_gets_cors_headers(client):
    response = client.get("/health", headers={"origin": WEB_ORIGIN})
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN

    preflight = client.options(
        "/transcribe",
        headers={"origin": WEB_ORIGIN, "access-control-request-method": "POST"},
    )
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == WEB_ORIGIN


def test_errors_also_carry_cors_headers(client, monkeypatch):
    # Without the header a browser cannot read the error body.
    response = client.post(
        "/transcribe",
        files={"audio": ("clip", b"", "audio/wav")},
        headers={"origin": WEB_ORIGIN},
    )
    assert_error(response, 400, "invalid_request")
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN

    monkeypatch.setattr(app_module, "decode_audio", lambda *_: 1 / 0)
    response = client.post(
        "/transcribe",
        files={"audio": ("clip", wav_clip(1.0), "audio/wav")},
        headers={"origin": WEB_ORIGIN},
    )
    assert_error(response, 500, "internal_error")
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN


def test_other_origins_get_no_cors_headers(client):
    response = client.get("/health", headers={"origin": "https://evil.example"})
    assert "access-control-allow-origin" not in response.headers
