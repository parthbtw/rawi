"""Pushing checkpoints to the private Hugging Face repos.

Two repos, two tokens. Early checks and trial runs can only reach the scratch
repo, through `push_to_scratch`. Nothing in this module can write to the
winner repo. Tokens are read from the environment and are never printed or
saved.
"""

from __future__ import annotations

import json
import os
import shutil
from collections.abc import Mapping
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file

from rawi_train.config import SCRATCH_REPO, SCRATCH_TOKEN_ENV, WINNER_REPO

# The precision each base model is published in, used for the pushed files.
SERVING_DTYPES = {"cohere_asr_v2": torch.bfloat16, "whisper": torch.float16}
_DTYPE_NAMES = {torch.bfloat16: "bfloat16", torch.float16: "float16"}
WEIGHTS = "model.safetensors"


class PushRefusedError(RuntimeError):
    """Raised when a push would break the two repo rule."""


class TokenError(RuntimeError):
    """Raised when a token is missing or has the wrong reach."""


def read_token(name: str) -> str:
    """Return the token held in the environment variable `name`."""
    token = os.environ.get(name, "").strip()
    if not token:
        raise TokenError(
            f"The secret {name} is not set. Add it in Colab's secrets panel "
            "and switch on Notebook access."
        )
    return token


def to_serving_precision(folder: Path, dtype: torch.dtype) -> None:
    """Rewrite the saved weights of `folder` in half precision.

    Training keeps 32 bit master weights. The pushed files use the precision
    the base model is published in, which halves download and load time.
    """
    path = folder / WEIGHTS
    tensors = load_file(str(path))
    converted = {
        name: tensor.to(dtype) if tensor.is_floating_point() else tensor
        for name, tensor in tensors.items()
    }
    save_file(converted, str(path), metadata={"format": "pt"})
    config_path = folder / "config.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    config["dtype"] = _DTYPE_NAMES[dtype]
    config.pop("torch_dtype", None)
    config_path.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")


class FolderHub:
    """A stand-in for the Hub that copies into a local folder.

    Dry runs and tests use it, so no test ever needs a token or the network.
    """

    def __init__(self, root: Path) -> None:
        self.root = root

    def upload(self, folder: Path, repo: str, path_in_repo: str, message: str) -> str:
        target = self.root / repo / path_in_repo
        shutil.copytree(folder, target, dirs_exist_ok=True)
        log = self.root / repo / "commits.jsonl"
        count = len(log.read_text().splitlines()) if log.is_file() else 0
        revision = f"dryrun{count + 1:034d}"
        entry = {"revision": revision, "path": path_in_repo, "message": message}
        with log.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")
        return revision

    def files(self, repo: str, revision: str) -> list[str]:
        base = self.root / repo
        return sorted(
            str(path.relative_to(base))
            for path in base.rglob("*")
            if path.is_file() and path.name != "commits.jsonl"
        )

    def token_reach(self, repo: str) -> str:
        return "dry run"


class RealHub:
    """The Hugging Face Hub, used with one token."""

    def __init__(self, token: str) -> None:
        from huggingface_hub import HfApi

        self.api = HfApi(token=token)

    def upload(self, folder: Path, repo: str, path_in_repo: str, message: str) -> str:
        commit = self.api.upload_folder(
            folder_path=str(folder),
            repo_id=repo,
            repo_type="model",
            path_in_repo=path_in_repo or None,
            commit_message=message,
        )
        return commit.oid

    def files(self, repo: str, revision: str) -> list[str]:
        return sorted(
            self.api.list_repo_files(repo, revision=revision, repo_type="model")
        )

    def token_reach(self, repo: str) -> str:
        """Say what this token may do to `repo`: "write", "none" or "unknown"."""
        return token_reach(self.api.whoami(), repo)


def token_reach(identity: Mapping[str, object], repo: str) -> str:
    """Read what a token may do to a model repo from the Hub's whoami answer."""
    access = identity.get("auth", {}).get("accessToken", {})  # type: ignore[union-attr]
    role = access.get("role")
    if role == "write":
        return "write"
    if role == "read":
        return "none"
    if role != "fineGrained":
        return "unknown"
    owner = repo.split("/")[0].lower()
    for scope in access.get("fineGrained", {}).get("scoped", []):
        entity = scope.get("entity", {})
        name = str(entity.get("name", "")).lower()
        kind = entity.get("type")
        covers = (kind == "model" and name == repo.lower()) or (
            kind in {"user", "org"} and name == owner
        )
        if covers and "repo.write" in scope.get("permissions", []):
            return "write"
    return "none"


Hub = FolderHub | RealHub


def scratch_hub(hub_dir: Path | None) -> Hub:
    """The Hub as seen by the scratch token, or the stand-in for a dry run."""
    if hub_dir is not None:
        return FolderHub(hub_dir)
    return RealHub(read_token(SCRATCH_TOKEN_ENV))


def check_scratch_token(hub: Hub) -> dict[str, str]:
    """Check the scratch token can write the scratch repo and not the winner's."""
    reach = {
        "scratch": hub.token_reach(SCRATCH_REPO),
        "winner": hub.token_reach(WINNER_REPO),
    }
    if reach["winner"] == "write":
        raise TokenError(
            f"The {SCRATCH_TOKEN_ENV} token can also write to {WINNER_REPO}. "
            f"Create it again with write access to {SCRATCH_REPO} only."
        )
    if reach["scratch"] == "none":
        raise TokenError(
            f"The {SCRATCH_TOKEN_ENV} token cannot write to {SCRATCH_REPO}. "
            "Create it again with write access to that repo."
        )
    return reach


def push_to_scratch(
    hub: Hub, folder: Path, name: str, message: str
) -> dict[str, object]:
    """Upload a folder to the scratch repo under `name` and verify it arrived."""
    if not name.strip("/"):
        raise PushRefusedError("A scratch push needs a name for its folder.")
    return _push(hub, folder, SCRATCH_REPO, name.strip("/"), message)


def _push(
    hub: Hub, folder: Path, repo: str, path_in_repo: str, message: str
) -> dict[str, object]:
    revision = hub.upload(folder, repo, path_in_repo, message)
    prefix = f"{path_in_repo}/" if path_in_repo else ""
    expected = {
        prefix + str(path.relative_to(folder))
        for path in folder.rglob("*")
        if path.is_file()
    }
    missing = sorted(expected - set(hub.files(repo, revision)))
    if missing:
        raise RuntimeError(f"The push to {repo} is missing files: {missing[:5]}")
    return {
        "repo": repo,
        "path": path_in_repo,
        "revision": revision,
        "files": len(expected),
    }
