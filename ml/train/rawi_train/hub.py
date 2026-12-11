"""Pushing checkpoints to the private Hugging Face repos.

Two repos, two tokens. Early checks and trial runs can only reach the scratch
repo, through `push_to_scratch`. The winner repo is written by `push_winner`
alone, which takes the outcome of the selection rule and a whole model, and
uses a token of its own. Tokens are read from the environment and are never
printed or saved.
"""

from __future__ import annotations

import json
import os
import shutil
from collections.abc import Mapping
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file

from rawi_train.config import (
    READ_TOKEN_ENV,
    SCRATCH_REPO,
    SCRATCH_TOKEN_ENV,
    WINNER_REPO,
    WINNER_TOKEN_ENV,
)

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

    def upload(
        self,
        folder: Path,
        repo: str,
        path_in_repo: str,
        message: str,
        replace: bool = False,
    ) -> str:
        target = self.root / repo / path_in_repo
        log = self.root / repo / "commits.jsonl"
        count = len(log.read_text().splitlines()) if log.is_file() else 0
        if replace and target.is_dir():
            for path in target.iterdir():
                if path != log:
                    shutil.rmtree(path) if path.is_dir() else path.unlink()
        shutil.copytree(folder, target, dirs_exist_ok=True)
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

    def is_private(self, repo: str) -> bool | None:
        return True


class RealHub:
    """The Hugging Face Hub, used with one token."""

    def __init__(self, token: str) -> None:
        from huggingface_hub import HfApi

        self.api = HfApi(token=token)

    def upload(
        self,
        folder: Path,
        repo: str,
        path_in_repo: str,
        message: str,
        replace: bool = False,
    ) -> str:
        commit = self.api.upload_folder(
            folder_path=str(folder),
            repo_id=repo,
            repo_type="model",
            path_in_repo=path_in_repo or None,
            commit_message=message,
            # With `replace`, files of an earlier push that are not in this
            # one are removed in the same commit.
            delete_patterns=["*"] if replace else None,
        )
        return commit.oid

    def files(self, repo: str, revision: str) -> list[str]:
        return sorted(
            self.api.list_repo_files(repo, revision=revision, repo_type="model")
        )

    def token_reach(self, repo: str) -> str:
        """Say what this token may do to `repo`: "write", "none" or "unknown"."""
        return token_reach(self.api.whoami(), repo)

    def is_private(self, repo: str) -> bool | None:
        """Whether `repo` is private, or None when that cannot be read.

        A token that may only write one repo is not always allowed to read
        the repo's details, so the read token is asked as well.
        """
        from huggingface_hub import HfApi

        readers = [self.api]
        read_token = os.environ.get(READ_TOKEN_ENV, "").strip()
        if read_token:
            readers.append(HfApi(token=read_token))
        for api in readers:
            try:
                return bool(api.model_info(repo).private)
            except Exception:
                continue
        return None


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


def winner_hub(hub_dir: Path | None) -> Hub:
    """The Hub as seen by the winner token, or the stand-in for a dry run."""
    if hub_dir is not None:
        return FolderHub(hub_dir)
    return RealHub(read_token(WINNER_TOKEN_ENV))


def check_winner_token(hub: Hub) -> str:
    """Check the winner token can write the winner repo, before any heavy work."""
    reach = hub.token_reach(WINNER_REPO)
    if reach == "none":
        raise TokenError(
            f"The {WINNER_TOKEN_ENV} token cannot write to {WINNER_REPO}. "
            "Create it again with write access to that repo."
        )
    return reach


def push_winner(
    hub: Hub, folder: Path, selection: Mapping[str, object], message: str
) -> dict[str, object]:
    """Upload the checkpoint the selection rule chose to the winner repo.

    The files go to the root of the repo, where the speech service and the
    final scoring load them from. `selection` is the record the rule wrote,
    so there is no way to push a folder that the rule did not choose.
    """
    winner = selection.get("winner")
    if not isinstance(winner, Mapping) or not winner.get("run"):
        raise PushRefusedError("Only the winner of the selection rule is pushed.")
    if "selection_score" not in winner or int(winner.get("step", 0)) < 1:
        raise PushRefusedError("The winner must be a scored, fine-tuned checkpoint.")
    needed = (WEIGHTS, "config.json")
    absent = [name for name in needed if not (folder / name).is_file()]
    if absent:
        raise PushRefusedError(f"The winner folder is not a whole model: {absent}")
    return _push(hub, folder, WINNER_REPO, "", message, replace=True)


def _push(
    hub: Hub,
    folder: Path,
    repo: str,
    path_in_repo: str,
    message: str,
    replace: bool = False,
) -> dict[str, object]:
    # Weights trained on this data must never be published. A push goes
    # ahead only when the repo is known to be private.
    private = hub.is_private(repo)
    if private is not True:
        state = "public" if private is False else "not confirmed to be private"
        raise PushRefusedError(
            f"{repo} is {state}. Nothing was pushed. Make the repo private, and "
            f"check that the secret {READ_TOKEN_ENV} is set so this can be read."
        )
    revision = hub.upload(folder, repo, path_in_repo, message, replace)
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
