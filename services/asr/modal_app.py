"""Modal deployment of the Rawi speech service.

Deploy from this folder with `uv run modal deploy modal_app.py`. The deploy
workflow in .github/workflows/deploy-asr.yml does this on every push to main
that touches the service.

RAWI_MODEL_ID and RAWI_ALLOWED_ORIGINS are read where the deploy command
runs and are passed into the container, so the running service sees the
same values.
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

APP_NAME = "rawi-asr"
FUNCTION_NAME = "web"
# The service is served at https://<workspace>--rawi-asr.modal.run
URL_LABEL = "rawi-asr"

# Modal keeps one function call open for each WebSocket connection, so the
# function timeout must outlast the 30 minutes of audio one /stream
# connection may carry. The extra 5 minutes cover a slow start and finish.
TIMEOUT_SECONDS = 35 * 60
# The stub does almost no work per request, so one small container can hold
# many connections at once.
MAX_CONCURRENT_INPUTS = 100
# A ceiling on cost. The URL is public and has no access token, so traffic
# alone must not be able to start an unlimited number of containers.
MAX_CONTAINERS = 2

SERVICE_ENV = {
    "RAWI_MODEL_ID": os.environ.get("RAWI_MODEL_ID") or "stub",
    "RAWI_ALLOWED_ORIGINS": os.environ.get("RAWI_ALLOWED_ORIGINS") or "",
}

image = (
    modal.Image.debian_slim(python_version="3.12")
    # Installs the locked dependencies from pyproject.toml and uv.lock,
    # without the test tools.
    .uv_sync(str(Path(__file__).parent), extra_options="--no-dev")
    .add_local_python_source("rawi_asr")
)

app = modal.App(APP_NAME)


@app.function(
    image=image,
    env=SERVICE_ENV,
    timeout=TIMEOUT_SECONDS,
    max_containers=MAX_CONTAINERS,
)
@modal.concurrent(max_inputs=MAX_CONCURRENT_INPUTS)
@modal.asgi_app(label=URL_LABEL)
def web():
    from rawi_asr.app import create_app

    return create_app()
