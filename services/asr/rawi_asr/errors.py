"""Error codes and shapes from section 1.4 of docs/contract.md."""

from __future__ import annotations

from enum import StrEnum


class ErrorCode(StrEnum):
    INVALID_REQUEST = "invalid_request"
    AUDIO_TOO_LARGE = "audio_too_large"
    UNSUPPORTED_AUDIO = "unsupported_audio"
    AUDIO_TOO_LONG = "audio_too_long"
    INTERNAL_ERROR = "internal_error"
    MODEL_UNAVAILABLE = "model_unavailable"
    STREAMING_UNAVAILABLE = "streaming_unavailable"


# HTTP status for each code that can happen on GET /health and
# POST /transcribe.
HTTP_STATUS: dict[ErrorCode, int] = {
    ErrorCode.INVALID_REQUEST: 400,
    ErrorCode.AUDIO_TOO_LARGE: 413,
    ErrorCode.UNSUPPORTED_AUDIO: 415,
    ErrorCode.AUDIO_TOO_LONG: 422,
    ErrorCode.INTERNAL_ERROR: 500,
    ErrorCode.MODEL_UNAVAILABLE: 503,
}

# WebSocket close code for each code that can happen on /stream.
WS_CLOSE_CODE: dict[ErrorCode, int] = {
    ErrorCode.INVALID_REQUEST: 1008,
    ErrorCode.AUDIO_TOO_LONG: 1008,
    ErrorCode.STREAMING_UNAVAILABLE: 1008,
    ErrorCode.MODEL_UNAVAILABLE: 1011,
    ErrorCode.INTERNAL_ERROR: 1011,
}

INTERNAL_ERROR_MESSAGE = "Something went wrong in the speech service."


class ServiceError(Exception):
    """An error the client is told about, with a code from the contract."""

    def __init__(self, code: ErrorCode, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def http_error_body(code: ErrorCode, message: str) -> dict:
    return {"error": {"code": code.value, "message": message}}


def ws_error_message(code: ErrorCode, message: str) -> dict:
    return {"type": "error", "code": code.value, "message": message}
