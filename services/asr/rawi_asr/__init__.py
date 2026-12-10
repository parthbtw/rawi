"""Rawi speech service.

A FastAPI app that implements the speech service half of docs/contract.md.
The model is chosen by the environment variable RAWI_MODEL_ID. The value
"stub" selects fixed fake Arabic captions with realistic timing.
"""

from rawi_asr.config import ALLOWED_ORIGINS_ENV, MODEL_ID_ENV, STUB_MODEL_ID

__all__ = ["ALLOWED_ORIGINS_ENV", "MODEL_ID_ENV", "STUB_MODEL_ID"]
