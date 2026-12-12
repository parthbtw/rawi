"""Checks the Modal app definition without talking to Modal.

These tests cannot prove that a deploy works. They catch the mistakes that
can be seen from here: a missing web function, a timeout shorter than a
stream, or settings that do not reach the container.
"""

from __future__ import annotations

import importlib
import sys
import types

import modal
from fastapi import FastAPI
from fastapi.testclient import TestClient

from rawi_asr.config import MAX_STREAM_SECONDS

MODAL_ENVIRONMENT = (
    "RAWI_MODEL_ID",
    "RAWI_MODEL_REVISION",
    "RAWI_MODEL_FOLDER",
    "RAWI_ALLOWED_ORIGINS",
    "RAWI_LINE_TIMING",
    "RAWI_ASR_APP_NAME",
    "RAWI_ASR_GPU",
)
VERSION_0 = {
    "RAWI_MODEL_ID": "CohereLabs/cohere-transcribe-2.0",
    "RAWI_MODEL_REVISION": "e317dfd3fbb332e2478a9d8f6672a5a73731ce6b",
}


def load_modal_app(monkeypatch, **environment: str):
    for name in MODAL_ENVIRONMENT:
        monkeypatch.delenv(name, raising=False)
    for name, value in environment.items():
        monkeypatch.setenv(name, value)
    import modal_app

    return importlib.reload(modal_app)


def test_app_has_a_web_function(monkeypatch):
    module = load_modal_app(monkeypatch)
    assert module.app.name == "rawi-asr"
    assert isinstance(module.web, modal.Function)
    assert module.web.app is module.app
    assert module.web.name == "web"
    assert module.web.info().web_info is not None


def test_timeout_outlasts_the_longest_stream(monkeypatch):
    module = load_modal_app(monkeypatch)
    assert module.TIMEOUT_SECONDS > MAX_STREAM_SECONDS
    assert module.web.info().timeout == module.TIMEOUT_SECONDS


def test_one_container_can_hold_many_connections(monkeypatch):
    module = load_modal_app(monkeypatch)
    assert module.web.info().concurrency_info.max_inputs >= 10
    module = load_modal_app(monkeypatch, **VERSION_0)
    assert module.web.info().concurrency_info.max_inputs >= 10


def test_web_function_serves_the_fastapi_app(monkeypatch):
    module = load_modal_app(monkeypatch)
    asgi_app = module.web.local()
    assert isinstance(asgi_app, FastAPI)
    assert TestClient(asgi_app).get("/health").json() == {
        "status": "ok",
        "model_id": "stub",
        "model_revision": None,
        "streaming": True,
    }


def test_the_container_cap_stays_at_two(monkeypatch):
    assert load_modal_app(monkeypatch).MAX_CONTAINERS == 2
    assert load_modal_app(monkeypatch, **VERSION_0).MAX_CONTAINERS == 2


def test_the_stub_is_the_default_and_needs_no_gpu(monkeypatch):
    module = load_modal_app(monkeypatch)
    assert module.IS_STUB
    assert module.GPU is None
    assert module.SERVICE_ENV == {
        "RAWI_MODEL_ID": "stub",
        "RAWI_MODEL_REVISION": "",
        "RAWI_MODEL_FOLDER": "",
        "RAWI_ALLOWED_ORIGINS": "",
        "RAWI_LINE_TIMING": "",
        "RAWI_ASR_APP_NAME": "rawi-asr",
        "RAWI_ASR_GPU": "",
    }


def test_a_real_model_gets_a_gpu_and_its_pinned_revision(monkeypatch):
    module = load_modal_app(
        monkeypatch,
        **VERSION_0,
        RAWI_ALLOWED_ORIGINS="https://rawi.example",
        RAWI_LINE_TIMING="vad",
    )
    assert not module.IS_STUB
    assert module.GPU == "L4"
    assert module.SERVICE_ENV == {
        **VERSION_0,
        "RAWI_MODEL_FOLDER": "",
        "RAWI_ALLOWED_ORIGINS": "https://rawi.example",
        "RAWI_LINE_TIMING": "vad",
        "RAWI_ASR_APP_NAME": "rawi-asr",
        "RAWI_ASR_GPU": "L4",
        # The weights are in the image and nothing else may be fetched.
        "HF_HOME": "/models/huggingface",
        "HF_HUB_OFFLINE": "1",
    }
    # The Hugging Face token is for the image build only.
    assert "HF_TOKEN" not in module.SERVICE_ENV
    assert module.HF_SECRET_NAME == "rawi-hf"


def test_the_gpu_type_can_be_changed(monkeypatch):
    module = load_modal_app(monkeypatch, **VERSION_0, RAWI_ASR_GPU="A10")
    assert module.GPU == "A10"
    # The stub never takes one, whatever is asked.
    assert load_modal_app(monkeypatch, RAWI_ASR_GPU="A10").GPU is None


def test_a_second_app_can_run_under_another_name(monkeypatch):
    module = load_modal_app(monkeypatch, RAWI_ASR_APP_NAME="rawi-asr-dev")
    assert module.app.name == "rawi-asr-dev"
    assert module.URL_LABEL == "rawi-asr-dev"
    assert module.SERVICE_ENV["RAWI_ASR_APP_NAME"] == "rawi-asr-dev"


def test_download_model_fetches_exactly_the_pinned_revision(monkeypatch):
    module = load_modal_app(monkeypatch, **VERSION_0)
    asked: list[tuple[str, str]] = []
    hub = types.ModuleType("huggingface_hub")
    hub.snapshot_download = lambda repo_id, revision: asked.append((repo_id, revision))
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)

    module.download_model(**module.DOWNLOAD_ARGUMENTS)
    assert asked == [(VERSION_0["RAWI_MODEL_ID"], VERSION_0["RAWI_MODEL_REVISION"])]


def test_the_image_is_built_again_when_the_model_changes(monkeypatch):
    # Modal decides from the arguments of the build step, not from its
    # environment, whether the layer with the weights must be built again.
    steps: list[dict] = []
    real = modal.Image.run_function

    def recording(self, raw_f, **options):
        steps.append({"function": raw_f.__name__, **options})
        return real(self, raw_f, **options)

    monkeypatch.setattr(modal.Image, "run_function", recording)

    load_modal_app(monkeypatch, **VERSION_0)
    other = {
        "RAWI_MODEL_ID": "someone/another-model",
        "RAWI_MODEL_REVISION": "1" * 40,
        "RAWI_MODEL_FOLDER": "runs/my-run",
    }
    load_modal_app(monkeypatch, **other)
    load_modal_app(monkeypatch, **VERSION_0, RAWI_MODEL_FOLDER="runs/my-run")

    assert [step["function"] for step in steps] == ["download_model"] * 3
    assert [step["kwargs"] for step in steps] == [
        {
            "model_id": VERSION_0["RAWI_MODEL_ID"],
            "revision": VERSION_0["RAWI_MODEL_REVISION"],
            "folder": "",
        },
        {
            "model_id": "someone/another-model",
            "revision": "1" * 40,
            "folder": "runs/my-run",
        },
        {
            "model_id": VERSION_0["RAWI_MODEL_ID"],
            "revision": VERSION_0["RAWI_MODEL_REVISION"],
            "folder": "runs/my-run",
        },
    ]
    # The stub has no weights and no such step.
    steps.clear()
    load_modal_app(monkeypatch)
    assert steps == []


def test_download_model_fetches_only_the_named_folder(monkeypatch):
    module = load_modal_app(monkeypatch, **VERSION_0, RAWI_MODEL_FOLDER="/runs/my-run/")
    assert module.MODEL_FOLDER == "runs/my-run"
    assert module.SERVICE_ENV["RAWI_MODEL_FOLDER"] == "runs/my-run"
    asked: list[tuple[str, str, list[str]]] = []
    hub = types.ModuleType("huggingface_hub")
    hub.snapshot_download = lambda repo_id, revision, allow_patterns: asked.append(
        (repo_id, revision, allow_patterns)
    )
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)

    module.download_model(**module.DOWNLOAD_ARGUMENTS)
    assert asked == [
        (
            VERSION_0["RAWI_MODEL_ID"],
            VERSION_0["RAWI_MODEL_REVISION"],
            ["runs/my-run/*"],
        )
    ]
