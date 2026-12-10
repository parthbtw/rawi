"""Runs the smoke check against a real local server.

This is the same script the deploy workflow points at the live service, so
it is tested over real HTTP and a real WebSocket, not the in process client.
"""

from __future__ import annotations

import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

import pytest
import uvicorn

import smoke_check
from rawi_asr.app import create_app
from rawi_asr.config import Settings


@contextmanager
def serve(settings: Settings) -> Iterator[str]:
    """Serve the app on a free local port and yield its base URL."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    config = uvicorn.Config(
        create_app(settings), host="127.0.0.1", port=port, log_level="warning"
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started:
        assert time.monotonic() < deadline, "the test server did not start"
        time.sleep(0.02)
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(timeout=10)


@pytest.fixture(autouse=True)
def no_proxy(monkeypatch):
    # The check must reach the local test server directly.
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.lower(), raising=False)


def test_smoke_check_passes_against_the_stub(capsys):
    with serve(Settings(model_id="stub")) as url:
        assert smoke_check.main([url]) == 0

    output = capsys.readouterr().out
    assert "GET /health: ok, model_id is stub" in output
    assert "a 3.0 second clip came back with segment count 1" in output
    assert "WebSocket /stream: ok, 5 caption messages, 1 of them final" in output
    assert "All checks passed." in output


def test_smoke_check_fails_when_the_model_is_unavailable(capsys):
    with serve(Settings(model_id="not-a-real-model")) as url:
        assert smoke_check.main([url]) == 1

    output = capsys.readouterr().out
    assert "FAILED: POST /transcribe answered 503" in output
    assert "All checks passed." not in output


def test_smoke_check_fails_when_nothing_is_listening(monkeypatch, capsys):
    monkeypatch.setattr(smoke_check, "HEALTH_ATTEMPTS", 2)
    monkeypatch.setattr(smoke_check, "HEALTH_WAIT_SECONDS", 0.01)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]

    assert smoke_check.main([f"http://127.0.0.1:{port}"]) == 1
    assert "FAILED: GET /health failed" in capsys.readouterr().out


def test_smoke_check_needs_exactly_one_url(capsys):
    assert smoke_check.main([]) == 2
    assert "Usage" in capsys.readouterr().out
