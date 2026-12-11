"""The WebSocket /stream conversation from section 1.3 of docs/contract.md."""

from __future__ import annotations

import contextlib
import json
import logging
from collections.abc import Callable

from starlette.websockets import WebSocket, WebSocketDisconnect

from rawi_asr.config import (
    MAX_STREAM_SECONDS,
    STREAM_BYTES_PER_SAMPLE,
    STREAM_CHANNELS,
    STREAM_ENCODING,
    STREAM_SAMPLE_RATE,
    Settings,
)
from rawi_asr.engines import Engine
from rawi_asr.errors import (
    INTERNAL_ERROR_MESSAGE,
    WS_CLOSE_CODE,
    ErrorCode,
    ServiceError,
    ws_error_message,
)
from rawi_asr.stub import Caption

logger = logging.getLogger(__name__)

# Close code for a handshake from a browser origin that is not allowed.
POLICY_VIOLATION = 1008


async def handle_stream(
    websocket: WebSocket,
    settings: Settings,
    get_engine: Callable[[], Engine],
    max_stream_seconds: float = MAX_STREAM_SECONDS,
) -> None:
    """Run one /stream connection from handshake to close.

    `get_engine` returns the loaded engine or raises `model_unavailable`.
    """
    origin = websocket.headers.get("origin")
    if origin is not None and not settings.allows_origin(origin.rstrip("/")):
        # Closing before accepting refuses the handshake with HTTP 403.
        await websocket.close(code=POLICY_VIOLATION)
        return

    await websocket.accept()
    try:
        await _converse(websocket, get_engine, max_stream_seconds)
    except WebSocketDisconnect:
        return
    except ServiceError as error:
        await _fail(websocket, error.code, error.message)
    except Exception:
        logger.exception("Unexpected error on /stream")
        await _fail(websocket, ErrorCode.INTERNAL_ERROR, INTERNAL_ERROR_MESSAGE)


async def _converse(
    websocket: WebSocket, get_engine: Callable[[], Engine], max_stream_seconds: float
) -> None:
    _check_start(await _receive(websocket))
    engine = get_engine()
    if not engine.streaming:
        # A real model has no live mode yet. Saying so is better than
        # sending captions that did not come from the model named.
        raise ServiceError(
            ErrorCode.STREAMING_UNAVAILABLE,
            f"Live captions are not available with the model '{engine.model_id}'. "
            "Send recorded clips to POST /transcribe.",
        )
    await websocket.send_json({"type": "ready", "model_id": engine.model_id})

    session = engine.open_stream()
    bytes_received = 0
    while True:
        message = await _receive(websocket)
        audio = message.get("bytes")
        if audio is not None:
            bytes_received += len(audio)
            samples = bytes_received // (STREAM_BYTES_PER_SAMPLE * STREAM_CHANNELS)
            audio_seconds = samples / STREAM_SAMPLE_RATE
            if audio_seconds > max_stream_seconds:
                raise ServiceError(
                    ErrorCode.AUDIO_TOO_LONG,
                    "One connection carries at most "
                    f"{max_stream_seconds / 60:g} minutes of audio.",
                )
            for caption in session.advance(audio_seconds):
                await websocket.send_json(_caption_message(caption))
            continue

        if _parse_json(message.get("text")).get("type") != "stop":
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                "After the start message, send audio as binary frames "
                "or a stop message.",
            )
        for caption in session.finish():
            await websocket.send_json(_caption_message(caption))
        await websocket.send_json({"type": "done"})
        await websocket.close(code=1000)
        return


async def _receive(websocket: WebSocket) -> dict:
    message = await websocket.receive()
    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(message.get("code", 1005))
    return message


def _parse_json(text: str | None) -> dict:
    """Return the JSON object in a text frame, or an empty dict."""
    if text is None:
        return {}
    try:
        value = json.loads(text)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def _check_start(message: dict) -> None:
    start = _parse_json(message.get("text"))
    if start.get("type") != "start":
        raise ServiceError(
            ErrorCode.INVALID_REQUEST, "The first message must be a start message."
        )
    wanted = {
        "sample_rate": STREAM_SAMPLE_RATE,
        "encoding": STREAM_ENCODING,
        "channels": STREAM_CHANNELS,
    }
    for field, value in wanted.items():
        given = start.get(field)
        if isinstance(given, bool) or given != value:
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                "The audio format must be "
                f"sample_rate {STREAM_SAMPLE_RATE}, encoding {STREAM_ENCODING}, "
                f"channels {STREAM_CHANNELS}.",
            )


def _caption_message(caption: Caption) -> dict:
    return {
        "type": caption.kind,
        "segment_id": caption.segment_id,
        "start": caption.start,
        "end": caption.end,
        "text": caption.text,
    }


async def _fail(websocket: WebSocket, code: ErrorCode, message: str) -> None:
    """Send the error frame, then close with the code the contract names."""
    # The client may already be gone, in which case there is nobody to tell.
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await websocket.send_json(ws_error_message(code, message))
        await websocket.close(code=WS_CLOSE_CODE[code])
