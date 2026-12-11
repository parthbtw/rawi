from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from rawi_asr.app import create_app
from rawi_asr.config import Settings

WEB_ORIGIN = "http://localhost:3000"


@pytest.fixture
def settings() -> Settings:
    return Settings(model_id="stub", allowed_origins=(WEB_ORIGIN,))


@pytest.fixture
def client(settings: Settings) -> TestClient:
    return TestClient(create_app(settings))


@pytest.fixture
def unavailable_client() -> TestClient:
    """A service whose RAWI_MODEL_ID names a model that cannot be loaded."""
    return TestClient(
        create_app(Settings(model_id="not-a-real-model", allowed_origins=(WEB_ORIGIN,)))
    )
