"""Checks that a running speech service answers on all three endpoints.

Usage, from services/asr:

    uv run python smoke_check.py https://<workspace>--rawi-asr.modal.run
    uv run python smoke_check.py http://127.0.0.1:8000

It sends a short silent clip to POST /transcribe and a short live session to
WebSocket /stream, and exits with an error if any answer breaks the shapes
in docs/contract.md. The deploy workflow runs it after every deploy.
"""

from __future__ import annotations

import io
import json
import sys
import time
import wave

import httpx2
from websockets.exceptions import ConnectionClosed
from websockets.sync.client import connect

# A new container can take a while to start, so the first call is retried.
HEALTH_ATTEMPTS = 12
HEALTH_WAIT_SECONDS = 5.0
REQUEST_TIMEOUT_SECONDS = 60.0

START = {"type": "start", "sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1}


class CheckFailed(Exception):
    pass


def expect(condition: bool, problem: str) -> None:
    if not condition:
        raise CheckFailed(problem)


def silent_wav(seconds: float) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(16000)
        writer.writeframes(b"\x00\x00" * round(seconds * 16000))
    return buffer.getvalue()


def check_health(client: httpx2.Client) -> str:
    problem = "no attempt was made"
    for attempt in range(HEALTH_ATTEMPTS):
        if attempt:
            time.sleep(HEALTH_WAIT_SECONDS)
        try:
            response = client.get("/health")
        except httpx2.HTTPError as error:
            problem = f"GET /health failed: {error!r}"
            continue
        if response.status_code == 200:
            body = response.json()
            expect(body.get("status") == "ok", f"GET /health answered {body}")
            return body["model_id"]
        problem = f"GET /health answered {response.status_code}: {response.text[:200]}"
    raise CheckFailed(problem)


def check_transcribe(client: httpx2.Client, model_id: str) -> dict:
    response = client.post(
        "/transcribe", files={"audio": ("clip.wav", silent_wav(3.0), "audio/wav")}
    )
    expect(
        response.status_code == 200,
        f"POST /transcribe answered {response.status_code}: {response.text[:200]}",
    )
    body = response.json()
    expect(body.get("model_id") == model_id, f"unexpected model_id in {body}")
    expect(body.get("language") == "ar", f"unexpected language in {body}")
    expect(body.get("duration") == 3.0, f"unexpected duration in {body}")
    segments = body.get("segments")
    expect(isinstance(segments, list), f"segments is not a list in {body}")
    for position, segment in enumerate(segments):
        expect(segment["id"] == position, f"segment ids are out of order: {segments}")
        expect(segment["end"] > segment["start"], f"segment has no length: {segment}")
        expect(bool(segment["text"]), f"segment text is empty: {segment}")

    rejected = client.post(
        "/transcribe", files={"audio": ("clip.wav", b"", "audio/wav")}
    )
    expect(
        rejected.status_code == 400
        and rejected.json().get("error", {}).get("code") == "invalid_request",
        "an empty file was not rejected with invalid_request: "
        f"{rejected.status_code} {rejected.text[:200]}",
    )
    return body


def check_stream(base_url: str, model_id: str) -> list[dict]:
    url = base_url.replace("http", "ws", 1) + "/stream"
    messages: list[dict] = []
    with connect(url, open_timeout=REQUEST_TIMEOUT_SECONDS) as websocket:
        websocket.send(json.dumps(START))
        ready = json.loads(websocket.recv(timeout=REQUEST_TIMEOUT_SECONDS))
        expect(
            ready == {"type": "ready", "model_id": model_id},
            f"expected a ready message, got {ready}",
        )
        # 2.5 seconds of silence in frames of 250 milliseconds.
        for _ in range(10):
            websocket.send(b"\x00" * 8000)
        websocket.send(json.dumps({"type": "stop"}))
        try:
            while True:
                messages.append(
                    json.loads(websocket.recv(timeout=REQUEST_TIMEOUT_SECONDS))
                )
        except ConnectionClosed as closed:
            close_code = closed.rcvd.code if closed.rcvd else None

    expect(close_code == 1000, f"the socket closed with code {close_code}")
    expect(bool(messages), "the server sent nothing after stop")
    expect(messages[-1] == {"type": "done"}, f"the last message was {messages[-1]}")
    captions = messages[:-1]
    for caption in captions:
        expect(
            caption.get("type") in {"partial", "final"},
            f"unexpected message on /stream: {caption}",
        )
    return captions


def run(base_url: str) -> None:
    base_url = base_url.rstrip("/")
    print(f"Speech service URL: {base_url}")
    with httpx2.Client(base_url=base_url, timeout=REQUEST_TIMEOUT_SECONDS) as client:
        model_id = check_health(client)
        print(f"GET /health: ok, model_id is {model_id}")
        body = check_transcribe(client, model_id)
        print(
            f"POST /transcribe: ok, a {body['duration']} second clip "
            f"came back with segment count {len(body['segments'])}"
        )
    captions = check_stream(base_url, model_id)
    finals = sum(caption["type"] == "final" for caption in captions)
    print(
        f"WebSocket /stream: ok, {len(captions)} caption messages, "
        f"{finals} of them final, closed with code 1000"
    )


def main(arguments: list[str]) -> int:
    if len(arguments) != 1:
        print(__doc__)
        return 2
    try:
        run(arguments[0])
    except CheckFailed as failure:
        print(f"FAILED: {failure}")
        return 1
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
