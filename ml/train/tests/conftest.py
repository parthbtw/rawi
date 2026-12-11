"""Shared fixtures: tiny random models with the real architectures.

Building a tiny model downloads the small processor and config files of its
base from the Hugging Face Hub (a few megabytes, no weights). Without a
connection those tests are skipped, unless RAWI_REQUIRE_HUB is 1, as it is in
CI, where a missing connection must fail the run instead.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from rawi_train.config import BASES
from rawi_train.data import sample_clips, save_store
from rawi_train.tiny import build_tiny


@pytest.fixture(scope="session")
def tiny_models(tmp_path_factory) -> dict[str, Path]:
    """One tiny model folder per base, shared by the whole test session."""
    root = tmp_path_factory.mktemp("tiny")
    try:
        return {key: build_tiny(base, root / key) for key, base in BASES.items()}
    except Exception as error:
        if os.environ.get("RAWI_REQUIRE_HUB") == "1":
            raise
        pytest.skip(f"The Hugging Face Hub is not reachable: {error}")


@pytest.fixture(params=list(BASES))
def base_key(request) -> str:
    return request.param


@pytest.fixture
def clips():
    return sample_clips(8)


@pytest.fixture
def store_dir(tmp_path, clips) -> Path:
    folder = tmp_path / "store"
    save_store(folder, clips)
    return folder
