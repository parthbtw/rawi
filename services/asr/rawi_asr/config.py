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

# Name of the environment variable that pins a real model to one exact
# commit of its Hugging Face repo. Required for every model except the stub.
MODEL_REVISION_ENV = "RAWI_MODEL_REVISION"
# Name of the environment variable that names a folder inside the model
# repo to load the model from. Empty means the top level of the repo. It is
# for trying a training checkpoint that sits in a folder of a shared repo.
MODEL_FOLDER_ENV = "RAWI_MODEL_FOLDER"
# Name of the environment variable that picks where caption line times come
# from. See LINE_TIMINGS below.
LINE_TIMING_ENV = "RAWI_LINE_TIMING"

# Name of the environment variable that names the GPU the deploy asked
# for. When it is set, a real model refuses to load on the CPU.
GPU_ENV = "RAWI_ASR_GPU"

STUB_MODEL_ID = "stub"

# Line times come from the model's own word timestamps.
LINE_TIMING_WORDS = "words"
# Line times come from where the audio is loud enough to be speech. For a
# model whose word timestamps cannot be trusted.
LINE_TIMING_VAD = "vad"
LINE_TIMINGS = (LINE_TIMING_WORDS, LINE_TIMING_VAD)

# Every engine gets the clip as mono samples at this rate.
ENGINE_SAMPLE_RATE = 16000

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
    model_revision: str | None = None
    # A folder inside the model repo, or None for the top level.
    model_folder: str | None = None
    line_timing: str = LINE_TIMING_WORDS
    # True when the deploy asked for a GPU. A real model then fails to load
    # if no GPU can be used, in place of running slowly on the CPU.
    require_gpu: bool = False

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if environ is None else environ
        model_id = env.get(MODEL_ID_ENV, "").strip() or STUB_MODEL_ID
        origins = tuple(
            origin.strip().rstrip("/")
            for origin in env.get(ALLOWED_ORIGINS_ENV, "").split(",")
            if origin.strip()
        )
        return cls(
            model_id=model_id,
            allowed_origins=origins,
            model_revision=env.get(MODEL_REVISION_ENV, "").strip() or None,
            model_folder=env.get(MODEL_FOLDER_ENV, "").strip().strip("/") or None,
            line_timing=env.get(LINE_TIMING_ENV, "").strip() or LINE_TIMING_WORDS,
            require_gpu=bool(env.get(GPU_ENV, "").strip()),
        )

    @property
    def is_stub(self) -> bool:
        return self.model_id == STUB_MODEL_ID

    def allows_origin(self, origin: str) -> bool:
        return "*" in self.allowed_origins or origin in self.allowed_origins
