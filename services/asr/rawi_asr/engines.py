"""Picks and builds the engine for the configured model.

An engine turns one decoded clip into caption lines. The stub returns fixed
fake captions. Any other model id is a Hugging Face repo loaded by
`rawi_asr.hf_engine`.
"""

from __future__ import annotations

from typing import Protocol

from rawi_asr.audio import DecodedAudio
from rawi_asr.config import Settings
from rawi_asr.lines import Line
from rawi_asr.stub import StubEngine, StubStream


class Engine(Protocol):
    # The id the service reports in every answer.
    model_id: str
    # The exact commit of the model repo that was loaded. None for the stub.
    model_revision: str | None
    # Whether WebSocket /stream works with this engine.
    streaming: bool

    def transcribe(self, audio: DecodedAudio) -> list[Line]:
        """Return the caption lines for one clip, in time order."""
        ...

    def open_stream(self) -> StubStream:
        """Start one live session. Only called when `streaming` is true."""
        ...


def build_engine(settings: Settings) -> Engine:
    """Load the engine for `settings`.

    Raises ServiceError with `model_unavailable` when the model cannot be
    loaded, which the contract reports with status 503.
    """
    if settings.is_stub:
        return StubEngine()
    # Imported here so the stub never needs the model packages.
    from rawi_asr.hf_engine import load_hf_engine

    return load_hf_engine(settings)
