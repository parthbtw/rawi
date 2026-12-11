"""Checks that a running speech service answers as docs/contract.md says.

Usage, from services/asr:

    uv run python smoke_check.py URL [--expect-model-id ID] [--expect-revision SHA]

    uv run python smoke_check.py https://<workspace>--rawi-asr.modal.run
    uv run python smoke_check.py http://127.0.0.1:8000

It always checks GET /health, POST /transcribe with a silent clip and a
rejected upload, and WebSocket /stream.

With `--expect-model-id` and `--expect-revision` it fails when the service
reports a different model or a different revision of it. The deploy
workflow passes the values it meant to deploy.

Right after a deploy the copy that ran before can still be the one that
answers. So GET /health is asked again until the service answers as
intended, for at most ten minutes, before anything else is checked.

When the service runs a real model it also sends real Arabic speech: two
sentences with two seconds of silence between them (see check_clips.py).
The answer must have separate lines on each side of the silence, at the
right times, with text close to what was said. A silent clip must come back
with no lines.

It exits with an error if any check fails.
"""

from __future__ import annotations

import argparse
import difflib
import json
import sys
import time
import unicodedata

import httpx2
from websockets.exceptions import ConnectionClosed
from websockets.sync.client import connect

import check_clips

STUB_MODEL_ID = "stub"
# A new container can take a while to start, and one with a real model
# longer still. Until it has started, nothing answers, or the copy that ran
# before the deploy answers. So GET /health is asked again, this often and
# for at most this long, until the service answers as intended.
HEALTH_LIMIT_SECONDS = 600.0
HEALTH_WAIT_SECONDS = 5.0
# Modal cuts an HTTP request off after 150 seconds.
REQUEST_TIMEOUT_SECONDS = 150.0

# How loosely the transcript of the real speech is compared: this share of
# the words, in order, must match what was said. It allows for the spelling
# choices that differ between models and catches a wrong or broken model.
MIN_TEXT_MATCH = 0.6
# How far a line may reach past the speech it belongs to, in seconds.
TIMING_SLACK_SECONDS = 0.75
# One line holds a few seconds of speech, never a whole long sentence.
MAX_LINE_SECONDS = 15.0

START = {"type": "start", "sample_rate": 16000, "encoding": "pcm_s16le", "channels": 1}


class CheckFailed(Exception):
    pass


class ModelDidNotLoad(CheckFailed):
    """The service is up and says its model did not load. Waiting is no use."""


def expect(condition: bool, problem: str) -> None:
    if not condition:
        raise CheckFailed(problem)


def check_health(
    client: httpx2.Client, model_id: str | None = None, revision: str | None = None
) -> dict:
    """Ask GET /health until the service answers as the deploy intended.

    A service that does not answer, answers in an older shape or reports
    another model than the one intended may be the copy from before the
    deploy, so it is asked again until HEALTH_LIMIT_SECONDS have passed.
    """
    started = time.monotonic()
    last_problem = ""
    while True:
        try:
            return health_once(client, model_id, revision)
        except ModelDidNotLoad:
            raise
        except CheckFailed as failure:
            problem = str(failure)
        waited = time.monotonic() - started
        if waited + HEALTH_WAIT_SECONDS > HEALTH_LIMIT_SECONDS:
            if waited >= HEALTH_WAIT_SECONDS:
                problem += f" (still so after {waited:.0f} seconds of waiting)"
            raise CheckFailed(problem)
        if problem != last_problem:
            print(
                f"Waiting for the service to answer as intended: {problem}",
                flush=True,
            )
            last_problem = problem
        time.sleep(HEALTH_WAIT_SECONDS)


def health_once(
    client: httpx2.Client, model_id: str | None, revision: str | None
) -> dict:
    """One GET /health. The body when it is as intended, CheckFailed if not."""
    try:
        response = client.get("/health")
    except httpx2.HTTPError as error:
        raise CheckFailed(f"GET /health failed: {error!r}") from error
    if response.status_code != 200:
        problem = f"GET /health answered {response.status_code}: {response.text[:300]}"
        if response.status_code == 503 and "model_unavailable" in response.text:
            raise ModelDidNotLoad(problem)
        raise CheckFailed(problem)
    try:
        body = response.json()
    except ValueError as error:
        raise CheckFailed(f"GET /health is not JSON: {response.text[:300]}") from error
    expect(isinstance(body, dict), f"GET /health answered {body}")
    expect(body.get("status") == "ok", f"GET /health answered {body}")
    expect(
        isinstance(body.get("model_id"), str) and bool(body["model_id"]),
        f"GET /health has no model_id: {body}",
    )
    revision_reported = body.get("model_revision", "")
    expect(
        "model_revision" in body
        and (
            revision_reported is None
            or (isinstance(revision_reported, str) and bool(revision_reported))
        ),
        f"GET /health has no usable model_revision: {body}",
    )
    expect(
        isinstance(body.get("streaming"), bool),
        f"GET /health has no streaming flag: {body}",
    )
    check_expected_model(body, model_id, revision)
    return body


def check_expected_model(
    health: dict, model_id: str | None, revision: str | None
) -> None:
    """Fail when the service runs another model than the deploy intended."""
    if model_id is not None:
        expect(
            health["model_id"] == model_id,
            f"the service reports model_id {health['model_id']!r} "
            f"but {model_id!r} was intended",
        )
    if revision is not None:
        expect(
            health["model_revision"] == revision,
            f"the service reports model_revision {health['model_revision']!r} "
            f"but {revision!r} was intended",
        )


def post_clip(client: httpx2.Client, wav: bytes) -> httpx2.Response:
    return client.post("/transcribe", files={"audio": ("clip.wav", wav, "audio/wav")})


def checked_segments(body: dict) -> list[dict]:
    """The segments of a /transcribe answer, after checking the contract rules."""
    segments = body.get("segments")
    expect(isinstance(segments, list), f"segments is not a list in {body}")
    previous_end = 0.0
    for position, segment in enumerate(segments):
        expect(segment["id"] == position, f"segment ids are out of order: {segments}")
        expect(segment["end"] > segment["start"], f"segment has no length: {segment}")
        expect(
            segment["start"] >= previous_end,
            f"segments overlap or are out of order at {segment}",
        )
        expect(
            segment["end"] <= body["duration"] + 0.01,
            f"segment ends after the clip does: {segment}",
        )
        expect(
            isinstance(segment["text"], str) and bool(segment["text"].strip()),
            f"segment text is empty: {segment}",
        )
        previous_end = segment["end"]
    return segments


def check_transcribe(client: httpx2.Client, model_id: str) -> dict:
    response = post_clip(client, check_clips.silent_wav(3.0))
    expect(
        response.status_code == 200,
        f"POST /transcribe answered {response.status_code}: {response.text[:300]}",
    )
    body = response.json()
    expect(body.get("model_id") == model_id, f"unexpected model_id in {body}")
    expect(body.get("language") == "ar", f"unexpected language in {body}")
    expect(body.get("duration") == 3.0, f"unexpected duration in {body}")
    segments = checked_segments(body)
    if model_id != STUB_MODEL_ID:
        expect(
            segments == [],
            f"a silent clip came back with lines from a real model: {segments}",
        )

    rejected = post_clip(client, b"")
    expect(
        rejected.status_code == 400
        and rejected.json().get("error", {}).get("code") == "invalid_request",
        "an empty file was not rejected with invalid_request: "
        f"{rejected.status_code} {rejected.text[:300]}",
    )
    return body


def normalise(text: str) -> list[str]:
    """Arabic words with marks, punctuation and letter variants evened out."""
    letters: list[str] = []
    for character in unicodedata.normalize("NFKD", text):
        category = unicodedata.category(character)
        if category.startswith("M") or character == "\N{ARABIC TATWEEL}":
            continue
        letters.append(character if category[0] in "LN" else " ")
    even = "".join(letters)
    for variant, plain in (
        ("\N{ARABIC LETTER ALEF WASLA}", "\N{ARABIC LETTER ALEF}"),
        ("\N{ARABIC LETTER ALEF MAKSURA}", "\N{ARABIC LETTER YEH}"),
        ("\N{ARABIC LETTER TEH MARBUTA}", "\N{ARABIC LETTER HEH}"),
    ):
        even = even.replace(variant, plain)
    return even.split()


def text_match(reference: str, heard: str) -> float:
    """The share of words, in order, that two texts have in common."""
    return difflib.SequenceMatcher(
        None, normalise(reference), normalise(heard), autojunk=False
    ).ratio()


def check_speech(client: httpx2.Client, model_id: str) -> dict:
    """Send two real sentences with silence between them and read the lines."""
    try:
        clip = check_clips.join(check_clips.fetch_all())
    except check_clips.ClipProblem as problem:
        raise CheckFailed(
            f"the real speech clip could not be built: {problem}"
        ) from problem
    response = post_clip(client, clip.wav)
    expect(
        response.status_code == 200,
        f"POST /transcribe with real speech answered {response.status_code}: "
        f"{response.text[:300]}",
    )
    body = response.json()
    expect(body.get("model_id") == model_id, f"unexpected model_id in {body}")
    expect(
        abs(body.get("duration", 0) - clip.duration) <= 0.05,
        f"the clip is {clip.duration:.2f} seconds but the answer says "
        f"{body.get('duration')}",
    )
    segments = checked_segments(body)
    for segment in segments:
        expect(
            segment["end"] - segment["start"] <= MAX_LINE_SECONDS,
            f"one line covers more than {MAX_LINE_SECONDS:g} seconds: {segment}",
        )

    # Every line must sit inside one of the utterances, give or take a
    # little, so no line may bridge the silence between them.
    heard: list[list[str]] = [[] for _ in clip.utterances]
    for segment in segments:
        owners = [
            position
            for position, utterance in enumerate(clip.utterances)
            if segment["start"] >= utterance.start - TIMING_SLACK_SECONDS
            and segment["end"] <= utterance.end + TIMING_SLACK_SECONDS
        ]
        expect(
            len(owners) == 1,
            "a line does not match when it was spoken. The sentences are at "
            + ", ".join(f"{u.start:.2f} to {u.end:.2f}" for u in clip.utterances)
            + f" and the line is {segment}",
        )
        heard[owners[0]].append(segment["text"])
    for utterance, texts in zip(clip.utterances, heard, strict=True):
        expect(
            bool(texts),
            f"no line for the sentence at {utterance.start:.2f} to "
            f"{utterance.end:.2f}: {segments}",
        )
        match = text_match(utterance.reference, " ".join(texts))
        expect(
            match >= MIN_TEXT_MATCH,
            f"the text is too far from what was said (match {match:.2f}, "
            f"needed {MIN_TEXT_MATCH}). Said: {utterance.reference!r}. "
            f"Heard: {' '.join(texts)!r}",
        )
    return body


def check_stream(base_url: str, health: dict) -> str:
    url = base_url.replace("http", "ws", 1) + "/stream"
    try:
        with connect(url, open_timeout=REQUEST_TIMEOUT_SECONDS) as websocket:
            websocket.send(json.dumps(START))
            first = json.loads(websocket.recv(timeout=REQUEST_TIMEOUT_SECONDS))
            if not health["streaming"]:
                return _check_stream_refused(websocket, first)
            return _check_stream_session(websocket, first, health["model_id"])
    except TimeoutError as error:
        raise CheckFailed("the service stopped answering on /stream") from error


def _read_until_close(websocket) -> tuple[list[dict], int | None]:
    messages: list[dict] = []
    try:
        while True:
            messages.append(json.loads(websocket.recv(timeout=REQUEST_TIMEOUT_SECONDS)))
    except ConnectionClosed as closed:
        return messages, closed.rcvd.code if closed.rcvd else None


def _check_stream_refused(websocket, first: dict) -> str:
    """With no live captions, /stream must say so and send nothing else."""
    expect(
        first.get("type") == "error" and first.get("code") == "streaming_unavailable",
        "the service has no live captions, so /stream should answer with "
        f"one streaming_unavailable error, but it sent {first}",
    )
    extra, close_code = _read_until_close(websocket)
    expect(not extra, f"/stream sent more after its error: {extra}")
    expect(close_code == 1008, f"the socket closed with code {close_code}")
    return "refused with streaming_unavailable and close code 1008, as it should"


def _check_stream_session(websocket, first: dict, model_id: str) -> str:
    expect(
        first == {"type": "ready", "model_id": model_id},
        f"expected a ready message, got {first}",
    )
    # 2.5 seconds of silence in frames of 250 milliseconds.
    for _ in range(10):
        websocket.send(b"\x00" * 8000)
    websocket.send(json.dumps({"type": "stop"}))
    messages, close_code = _read_until_close(websocket)
    expect(close_code == 1000, f"the socket closed with code {close_code}")
    expect(bool(messages), "the server sent nothing after stop")
    expect(messages[-1] == {"type": "done"}, f"the last message was {messages[-1]}")
    captions = messages[:-1]
    for caption in captions:
        expect(
            caption.get("type") in {"partial", "final"},
            f"unexpected message on /stream: {caption}",
        )
    finals = sum(caption["type"] == "final" for caption in captions)
    return (
        f"{len(captions)} caption messages, {finals} of them final, "
        "closed with code 1000"
    )


def run(base_url: str, model_id: str | None, revision: str | None) -> None:
    base_url = base_url.rstrip("/")
    print(f"Speech service URL: {base_url}")
    with httpx2.Client(base_url=base_url, timeout=REQUEST_TIMEOUT_SECONDS) as client:
        health = check_health(client, model_id, revision)
        print(
            f"GET /health: ok, model_id is {health['model_id']}, "
            f"model_revision is {health['model_revision']}, "
            f"streaming is {str(health['streaming']).lower()}"
        )
        if model_id is not None or revision is not None:
            print("The model and revision are the ones intended.")
        body = check_transcribe(client, health["model_id"])
        print(
            f"POST /transcribe: ok, a silent {body['duration']} second clip "
            f"came back with segment count {len(body['segments'])}"
        )
        if health["model_id"] != STUB_MODEL_ID:
            started = time.monotonic()
            body = check_speech(client, health["model_id"])
            print(
                f"POST /transcribe with real speech: ok, a {body['duration']} "
                f"second clip came back in {time.monotonic() - started:.1f} "
                f"seconds with {len(body['segments'])} lines:"
            )
            for segment in body["segments"]:
                print(
                    f"  {segment['start']:6.2f} to {segment['end']:6.2f}  "
                    f"{segment['text']}"
                )
    print(f"WebSocket /stream: ok, {check_stream(base_url, health)}")


def main(arguments: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description="Check a running Rawi speech service.", add_help=True
    )
    parser.add_argument("url", help="base URL of the service")
    parser.add_argument(
        "--expect-model-id", help="fail unless the service reports this model id"
    )
    parser.add_argument(
        "--expect-revision",
        help="fail unless the service reports this model revision",
    )
    try:
        options = parser.parse_args(arguments)
    except SystemExit:
        print(__doc__)
        return 2
    try:
        run(options.url, options.expect_model_id, options.expect_revision)
    except CheckFailed as failure:
        print(f"FAILED: {failure}")
        return 1
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
