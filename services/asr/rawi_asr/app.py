"""The FastAPI app: GET /health, POST /transcribe and WebSocket /stream.

Every shape here comes from docs/contract.md. Change the contract first, in
a pull request that updates both sides, and only then this file.
"""

from __future__ import annotations

import logging
import sys

from fastapi import FastAPI, Request, WebSocket
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException

from rawi_asr.audio import decode_audio
from rawi_asr.config import (
    ACCEPTED_AUDIO_TYPES,
    MAX_CLIP_SECONDS,
    MAX_FILE_BYTES,
    MAX_STREAM_SECONDS,
    Settings,
)
from rawi_asr.engines import Engine, build_engine
from rawi_asr.errors import (
    HTTP_STATUS,
    INTERNAL_ERROR_MESSAGE,
    ErrorCode,
    ServiceError,
    http_error_body,
)
from rawi_asr.streaming import handle_stream

logger = logging.getLogger(__name__)

# Room for the multipart wrapping around a file of the largest allowed size.
_MULTIPART_OVERHEAD_BYTES = 1024 * 1024
_MAX_BODY_BYTES = MAX_FILE_BYTES + _MULTIPART_OVERHEAD_BYTES


class HealthResponse(BaseModel):
    status: str
    model_id: str
    model_revision: str | None
    streaming: bool


class Segment(BaseModel):
    id: int
    start: float
    end: float
    text: str


class TranscribeResponse(BaseModel):
    model_id: str
    language: str
    duration: float
    segments: list[Segment]


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


_TRANSCRIBE_OPENAPI = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["audio"],
                    "properties": {
                        "audio": {
                            "type": "string",
                            "format": "binary",
                            "description": "One audio file, at most 25 MB "
                            "and at most 300 seconds long.",
                        }
                    },
                }
            }
        },
    }
}
_TRANSCRIBE_ERRORS = {
    status: {"model": ErrorResponse} for status in sorted(HTTP_STATUS.values())
}


class _StderrHandler(logging.StreamHandler):
    """Writes to whatever `sys.stderr` is at the moment of each message."""

    def __init__(self) -> None:
        logging.Handler.__init__(self)
        self.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
        )

    @property
    def stream(self):
        return sys.stderr


def enable_service_log() -> None:
    """Make the service's own log lines appear, from INFO up.

    Python drops INFO messages unless something asks for them, and neither
    uvicorn nor Modal does that for the `rawi_asr` logger. Without this,
    the lines that name the loaded revision and time each clip are lost.
    The lines hold no transcript text and nothing from a request.
    """
    package_log = logging.getLogger("rawi_asr")
    package_log.setLevel(logging.INFO)
    if not any(isinstance(handler, _StderrHandler) for handler in package_log.handlers):
        package_log.addHandler(_StderrHandler())


class EngineHolder:
    """The engine, or the reason it could not be loaded."""

    def __init__(self, settings: Settings, engine: Engine | None = None) -> None:
        self._engine = engine
        self._problem: ServiceError | None = None
        if engine is None:
            try:
                self._engine = build_engine(settings)
            except ServiceError as problem:
                logger.error("The model is unavailable: %s", problem.message)
                self._problem = problem

    def get(self) -> Engine:
        """Return the engine, or raise `model_unavailable`."""
        if self._engine is None:
            assert self._problem is not None
            raise self._problem
        return self._engine


def create_app(
    settings: Settings | None = None,
    *,
    engine: Engine | None = None,
    max_stream_seconds: float = MAX_STREAM_SECONDS,
) -> FastAPI:
    """Build the app and load its model.

    Settings come from the environment unless given. The model is loaded
    here, before the app takes its first request, so a slow load is part of
    the start of the service and not of somebody's clip. Tests pass their
    own `engine`.
    """
    enable_service_log()
    settings = settings or Settings.from_env()
    holder = EngineHolder(settings, engine)
    app = FastAPI(
        title="Rawi speech service",
        version="1",
        description="Implements the speech service in docs/contract.md.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allowed_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    _add_error_handlers(app)

    @app.get("/health", responses={503: {"model": ErrorResponse}})
    async def health() -> HealthResponse:
        engine = holder.get()
        return HealthResponse(
            status="ok",
            model_id=engine.model_id,
            model_revision=engine.model_revision,
            streaming=engine.streaming,
        )

    @app.post(
        "/transcribe",
        responses=_TRANSCRIBE_ERRORS,
        openapi_extra=_TRANSCRIBE_OPENAPI,
    )
    async def transcribe(request: Request) -> TranscribeResponse:
        try:
            return await _transcribe(request, holder)
        except (ServiceError, StarletteHTTPException):
            raise
        except Exception as error:
            # Turned into a ServiceError here, rather than left to the last
            # resort handler, so the answer still carries the CORS headers a
            # browser needs to read it.
            logger.exception("Unexpected error on /transcribe")
            raise ServiceError(
                ErrorCode.INTERNAL_ERROR, INTERNAL_ERROR_MESSAGE
            ) from error

    @app.websocket("/stream")
    async def stream(websocket: WebSocket) -> None:
        await handle_stream(websocket, settings, holder.get, max_stream_seconds)

    return app


async def _transcribe(request: Request, holder: EngineHolder) -> TranscribeResponse:
    data = await _read_audio_field(request)
    engine = holder.get()
    audio = await run_in_threadpool(decode_audio, data, MAX_CLIP_SECONDS)
    lines = await run_in_threadpool(engine.transcribe, audio)
    return TranscribeResponse(
        model_id=engine.model_id,
        language="ar",
        duration=round(audio.duration, 2),
        segments=[
            Segment(id=position, start=line.start, end=line.end, text=line.text)
            for position, line in enumerate(lines)
        ],
    )


async def _read_audio_field(request: Request) -> bytes:
    """Return the bytes of the `audio` file field, or raise a ServiceError."""
    content_type = request.headers.get("content-type", "")
    if not content_type.lower().startswith("multipart/form-data"):
        raise ServiceError(
            ErrorCode.INVALID_REQUEST,
            "Send the clip as multipart/form-data with one file field named audio.",
        )

    too_large = ServiceError(
        ErrorCode.AUDIO_TOO_LARGE, "The file is larger than 25 MB."
    )
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > _MAX_BODY_BYTES:
        raise too_large

    # Count the body as it arrives, so an upload that does not declare its
    # size is also cut off once it passes the limit.
    received = 0

    async def limited_receive() -> dict:
        nonlocal received
        message = await request.receive()
        if message["type"] == "http.request":
            received += len(message.get("body", b""))
            if received > _MAX_BODY_BYTES:
                raise too_large
        return message

    async with Request(request.scope, limited_receive).form(max_files=1) as form:
        uploads = form.getlist("audio")
        if len(uploads) != 1 or not isinstance(uploads[0], UploadFile):
            raise ServiceError(
                ErrorCode.INVALID_REQUEST,
                "The request needs exactly one file field named audio.",
            )
        upload = uploads[0]
        data = await upload.read()
        file_type = (upload.content_type or "").split(";")[0].strip().lower()

    if not data:
        raise ServiceError(ErrorCode.INVALID_REQUEST, "The audio file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise too_large
    if file_type not in ACCEPTED_AUDIO_TYPES:
        raise ServiceError(
            ErrorCode.UNSUPPORTED_AUDIO,
            f"The file type '{file_type or 'unknown'}' is not accepted.",
        )
    return data


def _add_error_handlers(app: FastAPI) -> None:
    """Give every HTTP error the body from section 1.4 of the contract."""

    def respond(status: int, code: ErrorCode, message: str) -> JSONResponse:
        return JSONResponse(http_error_body(code, message), status_code=status)

    @app.exception_handler(ServiceError)
    async def service_error(_: Request, error: ServiceError) -> JSONResponse:
        return respond(HTTP_STATUS[error.code], error.code, error.message)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, __: RequestValidationError) -> JSONResponse:
        return respond(400, ErrorCode.INVALID_REQUEST, "The request is not valid.")

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, error: StarletteHTTPException) -> JSONResponse:
        # Errors raised by the framework itself, such as 404 for an unknown
        # path, 405 for a wrong method or 400 for a broken multipart body.
        # The status code is kept and the body takes the contract shape.
        if error.status_code >= 500:
            return respond(
                error.status_code, ErrorCode.INTERNAL_ERROR, INTERNAL_ERROR_MESSAGE
            )
        message = error.detail if isinstance(error.detail, str) else "Bad request."
        return respond(error.status_code, ErrorCode.INVALID_REQUEST, message)

    @app.exception_handler(Exception)
    async def unexpected(_: Request, error: Exception) -> JSONResponse:
        logger.error("Unexpected error", exc_info=error)
        return respond(500, ErrorCode.INTERNAL_ERROR, INTERNAL_ERROR_MESSAGE)
