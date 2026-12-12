from __future__ import annotations

import rawi_asr
from rawi_asr.config import Settings


def test_package_names_the_environment_variables():
    assert rawi_asr.MODEL_ID_ENV == "RAWI_MODEL_ID"
    assert rawi_asr.ALLOWED_ORIGINS_ENV == "RAWI_ALLOWED_ORIGINS"
    assert rawi_asr.STUB_MODEL_ID == "stub"


def test_model_id_comes_from_the_environment():
    settings = Settings.from_env({"RAWI_MODEL_ID": "some-model"})
    assert settings.model_id == "some-model"


def test_model_id_falls_back_to_the_stub_when_unset_or_blank():
    assert Settings.from_env({}).model_id == "stub"
    assert Settings.from_env({"RAWI_MODEL_ID": "  "}).model_id == "stub"


def test_allowed_origins_are_split_on_commas_and_tidied():
    settings = Settings.from_env(
        {"RAWI_ALLOWED_ORIGINS": " http://localhost:3000/ ,https://rawi.example ,"}
    )
    assert settings.allowed_origins == (
        "http://localhost:3000",
        "https://rawi.example",
    )


def test_no_origin_is_allowed_by_default():
    settings = Settings.from_env({})
    assert settings.allowed_origins == ()
    assert not settings.allows_origin("http://localhost:3000")


def test_star_allows_every_origin():
    settings = Settings.from_env({"RAWI_ALLOWED_ORIGINS": "*"})
    assert settings.allows_origin("https://anything.example")


def test_revision_and_line_timing_come_from_the_environment():
    settings = Settings.from_env(
        {"RAWI_MODEL_REVISION": " abc123 ", "RAWI_LINE_TIMING": "vad"}
    )
    assert settings.model_revision == "abc123"
    assert settings.line_timing == "vad"
    assert Settings.from_env({}).model_revision is None
    assert Settings.from_env({}).line_timing == "words"


def test_the_model_folder_comes_from_the_environment():
    settings = Settings.from_env({"RAWI_MODEL_FOLDER": " /runs/my-run/ "})
    assert settings.model_folder == "runs/my-run"
    assert Settings.from_env({}).model_folder is None
    assert Settings.from_env({"RAWI_MODEL_FOLDER": "  "}).model_folder is None


def test_a_named_gpu_means_the_model_must_run_on_one():
    assert Settings.from_env({"RAWI_ASR_GPU": "L4"}).require_gpu is True
    assert Settings.from_env({"RAWI_ASR_GPU": ""}).require_gpu is False
    assert Settings.from_env({}).require_gpu is False
