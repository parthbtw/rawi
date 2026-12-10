"""Settings and limits for the speech service.

The limits and accepted audio types are the ones in docs/contract.md. A test
reads the contract and fails if these values drift away from it.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

# Name of the environment variable that selects the model. The value "stub"
# selects fixed fake captions.
MODEL_ID_ENV = "RAWI_MODEL_ID"
# Name of the environment variable that lists the browser origins allowed to
# call the service, comma separated.
ALLOWED_ORIGINS_ENV = "RAWI_ALLOWED_ORIGINS"

STUB_MODEL_ID = "stub"

# POST /transcribe
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_CLIP_SECONDS = 300.0
ACCEPTED_AUDIO_TYPES = frozenset(
    {
        "audio/wav",
        "audio/x-wav",
        "audio/webm",
        "audio/ogg",
        "audio/mpeg",
        "audio/mp4",
        "audio/flac",
    }
)

# WebSocket /stream
MAX_STREAM_SECONDS = 30 * 60.0
STREAM_SAMPLE_RATE = 16000
STREAM_ENCODING = "pcm_s16le"
STREAM_CHANNELS = 1
STREAM_BYTES_PER_SAMPLE = 2


@dataclass(frozen=True)
class Settings:
    """What the service reads from its environment when it starts."""

    model_id: str = STUB_MODEL_ID
    allowed_origins: tuple[str, ...] = ()

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if environ is None else environ
        model_id = env.get(MODEL_ID_ENV, "").strip() or STUB_MODEL_ID
        origins = tuple(
            origin.strip().rstrip("/")
            for origin in env.get(ALLOWED_ORIGINS_ENV, "").split(",")
            if origin.strip()
        )
        return cls(model_id=model_id, allowed_origins=origins)

    def allows_origin(self, origin: str) -> bool:
        return "*" in self.allowed_origins or origin in self.allowed_origins
