import importlib

import rawi_asr


def test_package_names_the_model_environment_variable():
    assert rawi_asr.MODEL_ID_ENV == "RAWI_MODEL_ID"


def test_pinned_service_dependencies_import():
    for module in ("fastapi", "modal", "python_multipart"):
        assert importlib.import_module(module) is not None
