"""Decides what the speech service deploy workflow deploys.

Called by .github/workflows/deploy-asr.yml and needs only the Python
standard library. It reads the workflow's choices
from the environment, checks them, and writes the settings every later step
uses to the file named by GITHUB_ENV. It also writes a short summary of the
plan to GITHUB_STEP_SUMMARY.

The live copy takes its model only from repository variables. Only the dev
copy may be given a model in the boxes of a run started by hand.

It exits with an error, and a message for the Actions page, when the plan
is not safe to deploy: a real model without a pinned commit, a model id
that is not a Hugging Face repo id, or model boxes filled in for live.
"""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Mapping

STUB_MODEL_ID = "stub"
LIVE_APP = "rawi-asr"
DEV_APP = "rawi-asr-dev"
DEFAULT_ORIGINS = "http://localhost:3000"
LINE_TIMINGS = ("words", "vad")

_REPO_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*")
_FULL_COMMIT = re.compile(r"[0-9a-f]{40}")
_ORIGINS = re.compile(r"[A-Za-z0-9.:/*,_ -]+")


class PlanProblem(Exception):
    pass


def plan(environ: Mapping[str, str]) -> dict[str, str]:
    """Return the settings to deploy with, or raise PlanProblem."""

    def value(name: str) -> str:
        return environ.get(name, "").strip()

    target = value("TARGET") or "live"
    if target not in ("live", "dev"):
        raise PlanProblem(f"The target must be live or dev, not '{target}'.")

    if target == "live":
        if value("INPUT_MODEL_ID") or value("INPUT_MODEL_REVISION"):
            raise PlanProblem(
                "The model boxes are for the dev copy only. The live service "
                "takes its model from the repository variables RAWI_MODEL_ID "
                "and RAWI_MODEL_REVISION. Leave both boxes empty."
            )
        model_id = value("VAR_MODEL_ID")
        revision = value("VAR_MODEL_REVISION")
    else:
        model_id = value("INPUT_MODEL_ID") or value("VAR_MODEL_ID")
        revision = value("INPUT_MODEL_REVISION") or value("VAR_MODEL_REVISION")
    model_id = model_id or STUB_MODEL_ID

    if model_id == STUB_MODEL_ID:
        revision = ""
    else:
        if not _REPO_ID.fullmatch(model_id):
            raise PlanProblem(
                f"'{model_id}' is not a Hugging Face repo id. It must look "
                "like owner/name, for example CohereLabs/cohere-transcribe-2.0."
            )
        if not _FULL_COMMIT.fullmatch(revision):
            raise PlanProblem(
                f"The model '{model_id}' needs RAWI_MODEL_REVISION set to the "
                "full commit id of the revision to run: 40 characters, digits "
                "and the letters a to f. A branch name such as main is not "
                "accepted, because it can move."
            )

    origins = value("VAR_ALLOWED_ORIGINS") or DEFAULT_ORIGINS
    if not _ORIGINS.fullmatch(origins):
        raise PlanProblem(
            "RAWI_ALLOWED_ORIGINS holds a character that does not belong in "
            "a list of web addresses."
        )
    line_timing = value("VAR_LINE_TIMING")
    if line_timing and line_timing not in LINE_TIMINGS:
        raise PlanProblem(
            f"RAWI_LINE_TIMING is '{line_timing}'. "
            f"It must be empty or one of: {', '.join(LINE_TIMINGS)}."
        )

    return {
        "RAWI_ASR_APP_NAME": LIVE_APP if target == "live" else DEV_APP,
        "RAWI_MODEL_ID": model_id,
        "RAWI_MODEL_REVISION": revision,
        "RAWI_ALLOWED_ORIGINS": origins,
        "RAWI_LINE_TIMING": line_timing,
    }


def summary(settings: Mapping[str, str]) -> str:
    lines = [
        f"### Deploying the speech service to the Modal app "
        f"{settings['RAWI_ASR_APP_NAME']}",
        "",
        f"- Model: `{settings['RAWI_MODEL_ID']}`",
    ]
    if settings["RAWI_MODEL_REVISION"]:
        lines.append(f"- Revision: `{settings['RAWI_MODEL_REVISION']}`")
    lines.append(f"- Allowed origins: `{settings['RAWI_ALLOWED_ORIGINS']}`")
    if settings["RAWI_LINE_TIMING"]:
        lines.append(f"- Line timing: `{settings['RAWI_LINE_TIMING']}`")
    return "\n".join(lines) + "\n"


def main(environ: Mapping[str, str] | None = None) -> int:
    environ = os.environ if environ is None else environ
    try:
        settings = plan(environ)
    except PlanProblem as problem:
        print(f"::error::{problem}")
        return 1
    text = summary(settings)
    print(text)
    if environ.get("GITHUB_ENV"):
        with open(environ["GITHUB_ENV"], "a", encoding="utf-8") as env_file:
            for name, value in settings.items():
                env_file.write(f"{name}={value}\n")
    if environ.get("GITHUB_STEP_SUMMARY"):
        with open(environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
