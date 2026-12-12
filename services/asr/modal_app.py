"""Modal deployment of the Rawi speech service.

Deploy from this folder with `uv run modal deploy modal_app.py`. The deploy
workflow in .github/workflows/deploy-asr.yml does this.

Everything below is decided by environment variables read where the deploy
command runs. They are passed into the container too, so this file gives
the same answers when Modal imports it there.

    RAWI_MODEL_ID          `stub` (the default) or a Hugging Face repo id
    RAWI_MODEL_REVISION    full commit id of that repo, for a real model
    RAWI_MODEL_FOLDER      folder inside that repo that holds the model; empty
                           (the default) means the top level of the repo
    RAWI_ALLOWED_ORIGINS   browser origins allowed to call the service
    RAWI_LINE_TIMING       `words` (the default) or `vad`
    RAWI_ASR_APP_NAME      Modal app name and URL label, default `rawi-asr`
    RAWI_ASR_GPU           GPU type for a real model, default `L4`

The stub runs in a small container with no GPU. A real model runs on one
GPU, in an image that also holds the model packages and the model weights,
which are downloaded once while the image is built.
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

STUB_MODEL_ID = "stub"
MODEL_ID = os.environ.get("RAWI_MODEL_ID") or STUB_MODEL_ID
MODEL_REVISION = os.environ.get("RAWI_MODEL_REVISION") or ""
MODEL_FOLDER = (os.environ.get("RAWI_MODEL_FOLDER") or "").strip("/")
IS_STUB = MODEL_ID == STUB_MODEL_ID

# The live app is `rawi-asr`. A second app with another name, such as
# `rawi-asr-dev`, can run next to it for trying a change.
APP_NAME = os.environ.get("RAWI_ASR_APP_NAME") or "rawi-asr"
FUNCTION_NAME = "web"
# The service is served at https://<workspace>--<label>.<region>.modal.run
URL_LABEL = APP_NAME

# Modal keeps one function call open for each WebSocket connection, so the
# function timeout must outlast the 30 minutes of audio one /stream
# connection may carry. The extra 5 minutes cover a slow start and finish.
TIMEOUT_SECONDS = 35 * 60
# How long a container may take to start. Loading a real model is part of
# the start.
STARTUP_TIMEOUT_SECONDS = 10 * 60
# A ceiling on cost. The URL is public and has no access token, so traffic
# alone must not be able to start an unlimited number of containers.
MAX_CONTAINERS = 2
# The stub does almost no work per request, so one small container can hold
# many connections at once. A real model transcribes one clip at a time and
# the other requests in the same container wait their turn. Measured on an
# L4: the longest clip allowed (300 seconds) holds the GPU for about 5
# seconds, so 16 of them queued in one container all answer in about 80
# seconds, inside Modal's 150 second limit for a request.
MAX_CONCURRENT_INPUTS = 100 if IS_STUB else 16

# A 24 GB GPU that supports the bfloat16 numbers Cohere Transcribe 2.0 is
# stored in. Its weights take a little over 4 GB of it.
GPU = None if IS_STUB else (os.environ.get("RAWI_ASR_GPU") or "L4")
CPU_CORES = None if IS_STUB else 2.0
MEMORY_MIB = None if IS_STUB else 8 * 1024
# How long an idle container stays up before Modal stops it. A real model
# stays for 5 minutes, so the clips of one sitting do not each wait for a
# new container. None leaves Modal's default of 60 seconds.
SCALEDOWN_SECONDS = None if IS_STUB else 5 * 60

# The Modal secret with the Hugging Face read token, under the key
# HF_TOKEN. It is used only while the image is built, to download the
# weights. The running service has no token and no need for one.
HF_SECRET_NAME = "rawi-hf"
HF_CACHE = "/models/huggingface"

SERVICE_ENV = {
    "RAWI_MODEL_ID": MODEL_ID,
    "RAWI_MODEL_REVISION": MODEL_REVISION,
    "RAWI_MODEL_FOLDER": MODEL_FOLDER,
    "RAWI_ALLOWED_ORIGINS": os.environ.get("RAWI_ALLOWED_ORIGINS") or "",
    "RAWI_LINE_TIMING": os.environ.get("RAWI_LINE_TIMING") or "",
    "RAWI_ASR_APP_NAME": APP_NAME,
    "RAWI_ASR_GPU": GPU or "",
}
if not IS_STUB:
    # The weights are in the image. The running service must use exactly
    # those and never fetch anything else.
    SERVICE_ENV |= {"HF_HOME": HF_CACHE, "HF_HUB_OFFLINE": "1"}


def download_model(model_id: str, revision: str, folder: str) -> None:
    """Runs once while the image is built: puts the weights into it."""
    from huggingface_hub import snapshot_download

    # Only the model's own folder when one is named, not the whole repo: a
    # shared repo can hold many checkpoints of several gigabytes each.
    only = {"allow_patterns": [f"{folder}/*"]} if folder else {}
    snapshot_download(model_id, revision=revision, **only)


# Modal builds the layer with the weights again only when the source of
# download_model or these arguments change. The environment of the build
# does not count, so the model has to be named here: otherwise a deploy
# with another model would reuse the image that holds the old weights.
DOWNLOAD_ARGUMENTS = {
    "model_id": MODEL_ID,
    "revision": MODEL_REVISION,
    "folder": MODEL_FOLDER,
}

_project = str(Path(__file__).parent)
_base = modal.Image.debian_slim(python_version="3.12")
if IS_STUB:
    # The locked dependencies from pyproject.toml and uv.lock, without the
    # test tools.
    image = _base.uv_sync(_project, extra_options="--no-dev")
else:
    image = _base.uv_sync(
        _project, groups=["model"], extra_options="--no-dev"
    ).run_function(
        download_model,
        kwargs=DOWNLOAD_ARGUMENTS,
        # The build imports this file too, so it gets the same settings.
        env={
            "RAWI_MODEL_ID": MODEL_ID,
            "RAWI_MODEL_REVISION": MODEL_REVISION,
            "RAWI_MODEL_FOLDER": MODEL_FOLDER,
            "HF_HOME": HF_CACHE,
        },
        secrets=[modal.Secret.from_name(HF_SECRET_NAME, required_keys=["HF_TOKEN"])],
    )
image = image.add_local_python_source("rawi_asr")

app = modal.App(APP_NAME)


@app.function(
    image=image,
    env=SERVICE_ENV,
    gpu=GPU,
    cpu=CPU_CORES,
    memory=MEMORY_MIB,
    timeout=TIMEOUT_SECONDS,
    startup_timeout=STARTUP_TIMEOUT_SECONDS,
    scaledown_window=SCALEDOWN_SECONDS,
    max_containers=MAX_CONTAINERS,
)
@modal.concurrent(max_inputs=MAX_CONCURRENT_INPUTS)
@modal.asgi_app(label=URL_LABEL)
def web():
    from rawi_asr.app import create_app

    # Loads the model. Modal sends no request to this container before
    # this returns.
    return create_app()
