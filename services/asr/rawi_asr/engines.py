"""Picks the engine for a model id.

Only the stub exists so far. The real model is added here in a later round.
Until then any other model id counts as a model that failed to load, which
the contract reports as `model_unavailable`.
"""

from __future__ import annotations

from rawi_asr.config import STUB_MODEL_ID
from rawi_asr.errors import ErrorCode, ServiceError
from rawi_asr.stub import StubEngine


def get_engine(model_id: str) -> StubEngine:
    if model_id == STUB_MODEL_ID:
        return StubEngine()
    raise ServiceError(
        ErrorCode.MODEL_UNAVAILABLE,
        f"The model '{model_id}' is not available in this version of the service.",
    )
