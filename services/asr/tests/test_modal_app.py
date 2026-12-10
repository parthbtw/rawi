"""Checks the Modal app definition without talking to Modal.

These tests cannot prove that a deploy works. They catch the mistakes that
can be seen from here: a missing web function, a timeout shorter than a
stream, or settings that do not reach the container.
"""

from __future__ import annotations

import importlib

import modal
from fastapi import FastAPI
from fastapi.testclient import TestClient

from rawi_asr.config import MAX_STREAM_SECONDS


def load_modal_app(monkeypatch, **environment: str):
    for name in ("RAWI_MODEL_ID", "RAWI_ALLOWED_ORIGINS"):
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


def test_web_function_serves_the_fastapi_app(monkeypatch):
    module = load_modal_app(monkeypatch)
    asgi_app = module.web.local()
    assert isinstance(asgi_app, FastAPI)
    assert TestClient(asgi_app).get("/health").json() == {
        "status": "ok",
        "model_id": "stub",
    }


def test_container_settings_default_to_the_stub(monkeypatch):
    module = load_modal_app(monkeypatch)
    assert module.SERVICE_ENV == {
        "RAWI_MODEL_ID": "stub",
        "RAWI_ALLOWED_ORIGINS": "",
    }


def test_container_settings_come_from_the_deploy_environment(monkeypatch):
    module = load_modal_app(
        monkeypatch,
        RAWI_MODEL_ID="some-model",
        RAWI_ALLOWED_ORIGINS="https://rawi.example",
    )
    assert module.SERVICE_ENV == {
        "RAWI_MODEL_ID": "some-model",
        "RAWI_ALLOWED_ORIGINS": "https://rawi.example",
    }
