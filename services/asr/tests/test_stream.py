"""WebSocket /stream against section 1.3 and 1.4 of docs/contract.md."""

from __future__ import annotations

import json

import pytest
from conftest import WEB_ORIGIN
from fastapi.testclient import TestClient
from samples import pcm_silence
from starlette.websockets import WebSocketDisconnect

from rawi_asr import streaming
from rawi_asr.app import create_app
from rawi_asr.config import Settings
from rawi_asr.stub import SCRIPT, StubEngine

START = {"type": "start", "sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1}
# 250 milliseconds of audio, the frame size the contract recommends.
FRAME = pcm_silence(0.25)
assert len(FRAME) == 8000


def read_until_close(websocket) -> tuple[list[dict], int]:
    """Collect every text frame until the server closes; return the code too."""
    messages = []
    while True:
        frame = websocket.receive()
        if frame["type"] == "websocket.close":
            return messages, frame["code"]
        messages.append(json.loads(frame["text"]))


def run_session(client: TestClient, frames: list[bytes]) -> list[dict]:
    """A whole well behaved session. Returns the caption messages."""
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        assert websocket.receive_json() == {"type": "ready", "model_id": "stub"}
        for frame in frames:
            websocket.send_bytes(frame)
        websocket.send_json({"type": "stop"})
        messages, close_code = read_until_close(websocket)
    assert close_code == 1000
    assert messages[-1] == {"type": "done"}
    return messages[:-1]


def assert_caption_rules(captions: list[dict]) -> None:
    """The caption rules from section 1.3 of the contract."""
    finished: set[int] = set()
    highest_id = -1
    for caption in captions:
        assert set(caption) == {"type", "segment_id", "start", "end", "text"}
        assert caption["type"] in {"partial", "final"}
        segment_id = caption["segment_id"]
        assert isinstance(segment_id, int)
        # Ids count from 0, only go up, and never skip a segment.
        assert segment_id in {highest_id, highest_id + 1}
        # Nothing more arrives for a segment after its final.
        assert segment_id not in finished
        if segment_id > highest_id:
            # A new segment starts only once the previous one has its final.
            assert highest_id in finished or highest_id == -1
        highest_id = max(highest_id, segment_id)
        assert caption["text"]
        assert caption["end"] > caption["start"] >= 0
        if caption["type"] == "final":
            finished.add(segment_id)
    # Every segment that was mentioned got exactly one final.
    assert finished == set(range(highest_id + 1))


def expect_error(websocket, code: str, close_code: int) -> None:
    messages, closed_with = read_until_close(websocket)
    assert len(messages) == 1
    error = messages[0]
    assert set(error) == {"type", "code", "message"}
    assert error["type"] == "error"
    assert error["code"] == code
    assert error["message"]
    assert closed_with == close_code


def test_session_follows_the_message_flow(client):
    # 2.5 seconds: long enough for the whole first sentence.
    captions = run_session(client, [FRAME] * 10)

    assert_caption_rules(captions)
    words = SCRIPT[0].split()
    assert [caption["type"] for caption in captions] == ["partial"] * 4 + ["final"]
    assert [caption["text"] for caption in captions[:4]] == [
        " ".join(words[:count]) for count in range(1, 5)
    ]
    assert captions[-1] == {
        "type": "final",
        "segment_id": 0,
        "start": 0.3,
        "end": 2.3,
        "text": SCRIPT[0],
    }


def test_partial_ends_track_the_audio_received(client):
    captions = run_session(client, [FRAME] * 6)
    ends = [caption["end"] for caption in captions if caption["type"] == "partial"]
    assert ends == sorted(ends)
    assert ends[-1] <= 1.5


def test_long_session_follows_the_caption_rules(client):
    captions = run_session(client, [FRAME] * 240)

    assert_caption_rules(captions)
    finals = [caption for caption in captions if caption["type"] == "final"]
    assert len(finals) > len(SCRIPT)
    previous_end = 0.0
    for final in finals:
        assert final["start"] >= previous_end
        previous_end = final["end"]
    assert previous_end <= 60.0


def test_stream_and_transcribe_agree_for_the_same_audio(client):
    captions = run_session(client, [FRAME] * 100)
    finals = [
        (caption["start"], caption["end"], caption["text"])
        for caption in captions
        if caption["type"] == "final"
    ]
    expected = [(c.start, c.end, c.text) for c in StubEngine().final_captions(25.0)]
    assert finals == expected


def test_stop_mid_sentence_sends_the_remaining_final(client):
    # 1.5 seconds: three words of the first sentence have been spoken.
    captions = run_session(client, [FRAME] * 6)

    assert_caption_rules(captions)
    assert captions[-1] == {
        "type": "final",
        "segment_id": 0,
        "start": 0.3,
        "end": 1.5,
        "text": " ".join(SCRIPT[0].split()[:3]),
    }


def test_stop_without_audio_sends_only_done(client):
    assert run_session(client, []) == []


@pytest.mark.parametrize("chunk_bytes", [333, 3200, 64000])
def test_any_chunk_size_is_allowed(client, chunk_bytes):
    audio = pcm_silence(4.0)
    frames = [
        audio[offset : offset + chunk_bytes]
        for offset in range(0, len(audio), chunk_bytes)
    ]
    captions = run_session(client, frames)

    assert_caption_rules(captions)
    finals = [caption for caption in captions if caption["type"] == "final"]
    assert [final["text"] for final in finals] == [
        SCRIPT[0],
        " ".join(SCRIPT[1].split()[:3]),
    ]


def test_single_byte_frames_are_counted_as_half_samples(client):
    audio = pcm_silence(1.5)
    frames = [audio[:1], audio[1:2], audio[2:3], audio[3:]]
    captions = run_session(client, frames)
    assert captions[-1]["end"] == 1.5


def test_a_final_may_arrive_without_a_partial(client):
    captions = run_session(client, [pcm_silence(6.0)])
    assert_caption_rules(captions)
    assert [caption["type"] for caption in captions[:2]] == ["final", "final"]


@pytest.mark.parametrize(
    "first_frame",
    [
        "not json",
        json.dumps({"type": "stop"}),
        json.dumps({"sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1}),
        json.dumps([START]),
        json.dumps({**START, "sample_rate": 44100}),
        json.dumps({**START, "encoding": "opus"}),
        json.dumps({**START, "channels": 2}),
        json.dumps({"type": "start"}),
    ],
)
def test_bad_first_text_frame_is_invalid_request(client, first_frame):
    with client.websocket_connect("/stream") as websocket:
        websocket.send_text(first_frame)
        expect_error(websocket, "invalid_request", 1008)


def test_audio_before_start_is_invalid_request(client):
    with client.websocket_connect("/stream") as websocket:
        websocket.send_bytes(FRAME)
        expect_error(websocket, "invalid_request", 1008)


@pytest.mark.parametrize(
    "text_frame",
    ["not json", json.dumps({"type": "pause"}), json.dumps(START), json.dumps(7)],
)
def test_bad_text_frame_after_start_is_invalid_request(client, text_frame):
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        assert websocket.receive_json()["type"] == "ready"
        websocket.send_bytes(FRAME)
        websocket.send_text(text_frame)
        expect_error(websocket, "invalid_request", 1008)


def test_the_stream_limit_is_30_minutes():
    assert streaming.MAX_STREAM_SECONDS == 30 * 60


def test_audio_past_the_limit_is_too_long(settings):
    # The real limit is 30 minutes. This app is built with a 2 second limit
    # so the test does not have to send 57 MB of audio.
    client = TestClient(create_app(settings, max_stream_seconds=2.0))
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        assert websocket.receive_json()["type"] == "ready"
        # Eight frames are exactly 2 seconds, which is still allowed.
        for _ in range(8):
            websocket.send_bytes(FRAME)
        # The ninth frame goes past the limit. The stop message is only here
        # so that a service that missed the limit ends the test with "done"
        # instead of leaving it waiting.
        websocket.send_bytes(FRAME)
        websocket.send_json({"type": "stop"})
        messages, close_code = read_until_close(websocket)

    assert close_code == 1008
    assert messages[-1]["type"] == "error"
    assert messages[-1]["code"] == "audio_too_long"
    assert all(message["type"] == "partial" for message in messages[:-1])


def test_a_model_that_cannot_load_is_model_unavailable(unavailable_client):
    with unavailable_client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        expect_error(websocket, "model_unavailable", 1011)


def test_unexpected_failure_is_internal_error(client, monkeypatch):
    def explode(_message):
        raise RuntimeError("boom")

    monkeypatch.setattr(streaming, "_check_start", explode)
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        messages, close_code = read_until_close(websocket)

    assert close_code == 1011
    assert [message["code"] for message in messages] == ["internal_error"]
    assert "boom" not in messages[0]["message"]


def test_client_leaving_without_stop_does_not_break_the_service(client):
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        assert websocket.receive_json()["type"] == "ready"
        websocket.send_bytes(FRAME)
    # The service still answers after the abrupt close.
    assert run_session(client, [FRAME] * 10)[-1]["type"] == "final"


def test_allowed_browser_origin_can_connect(client):
    with client.websocket_connect(
        "/stream", headers={"origin": WEB_ORIGIN}
    ) as websocket:
        websocket.send_json(START)
        assert websocket.receive_json()["type"] == "ready"


def test_other_browser_origin_is_refused_at_the_handshake(client):
    with (
        pytest.raises(WebSocketDisconnect) as refused,
        client.websocket_connect("/stream", headers={"origin": "https://evil.example"}),
    ):
        pass
    assert refused.value.code == 1008


def test_client_without_an_origin_header_can_connect():
    # Tools such as curl send no origin header. Only browsers do.
    client = TestClient(create_app(Settings(allowed_origins=())))
    with client.websocket_connect("/stream") as websocket:
        websocket.send_json(START)
        assert websocket.receive_json()["type"] == "ready"
