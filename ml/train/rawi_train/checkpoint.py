"""Resume checkpoints: model weights, optimizer state and the run position.

A checkpoint is a folder named after its step. The file `COMPLETE` is written
last, so a checkpoint cut off by a disconnect is never loaded. Only the newest
complete checkpoint is kept.
"""

from __future__ import annotations

import json
import shutil
import time
from pathlib import Path

import torch
from safetensors.torch import load_model, save_model

COMPLETE = "COMPLETE"
STATE = "state.json"
MODEL = "model.safetensors"
OPTIMIZER = "optimizer.pt"
_PREFIX = "step-"


def _step_of(folder: Path) -> int:
    return int(folder.name.removeprefix(_PREFIX))


def _folders(root: Path) -> list[Path]:
    if not root.is_dir():
        return []
    found = [
        folder
        for folder in root.iterdir()
        if folder.is_dir() and folder.name.removeprefix(_PREFIX).isdigit()
    ]
    return sorted(found, key=_step_of)


def free_folder(folder: Path) -> None:
    """Delete a folder so that its space is really given back.

    Google Drive moves deleted files to the bin, where they still use space.
    Emptying each file first means the bin only ever holds empty files.
    """
    for path in folder.rglob("*"):
        if path.is_file():
            path.write_bytes(b"")
    shutil.rmtree(folder, ignore_errors=True)


def folder_bytes(folder: Path) -> int:
    return sum(path.stat().st_size for path in folder.rglob("*") if path.is_file())


class NoSpaceError(RuntimeError):
    """Raised when the checkpoint folder has too little free space."""


def checkpoint_bytes(model: torch.nn.Module) -> int:
    """About how large a checkpoint of `model` is: weights plus Adam state."""
    weights = sum(p.numel() * p.element_size() for p in model.parameters())
    return 3 * weights


def latest_checkpoint(root: Path) -> Path | None:
    """The newest complete checkpoint under `root`, if there is one."""
    complete = [folder for folder in _folders(root) if (folder / COMPLETE).is_file()]
    return complete[-1] if complete else None


def save_checkpoint(
    root: Path,
    step: int,
    model: torch.nn.Module,
    optimizer: torch.optim.Optimizer,
    state: dict[str, object],
) -> Path:
    """Write the checkpoint of `step`, then remove every older one."""
    started = time.monotonic()
    target = root / f"{_PREFIX}{step:07d}"
    if target.exists():
        free_folder(target)
    target.mkdir(parents=True)
    # The older checkpoint is kept until the new one is complete, so the new
    # one needs room of its own.
    needed, free = checkpoint_bytes(model), shutil.disk_usage(target).free
    if free < needed:
        free_folder(target)
        raise NoSpaceError(
            f"{root} has {free / 1e9:.1f} GB free and a checkpoint needs about "
            f"{needed / 1e9:.1f} GB. Free up space there and start again."
        )
    save_model(model, str(target / MODEL))
    extras = {
        "optimizer": optimizer.state_dict(),
        "torch_rng": torch.get_rng_state(),
        "cuda_rng": torch.cuda.get_rng_state_all() if torch.cuda.is_available() else [],
    }
    torch.save(extras, target / OPTIMIZER)
    record = {**state, "step": step}
    (target / STATE).write_text(json.dumps(record, indent=2), encoding="utf-8")
    (target / COMPLETE).write_text("ok\n", encoding="utf-8")
    for folder in _folders(root):
        if folder != target:
            free_folder(folder)
    record["save_seconds"] = round(time.monotonic() - started, 1)
    return target


def read_state(checkpoint: Path) -> dict[str, object]:
    return json.loads((checkpoint / STATE).read_text(encoding="utf-8"))


def load_checkpoint(
    checkpoint: Path,
    model: torch.nn.Module,
    optimizer: torch.optim.Optimizer | None = None,
) -> dict[str, object]:
    """Load weights (and optimizer state) from a checkpoint. Returns its state."""
    device = next(model.parameters()).device
    load_model(model, str(checkpoint / MODEL), device=str(device))
    if optimizer is not None:
        extras = torch.load(
            checkpoint / OPTIMIZER, map_location=device, weights_only=True
        )
        optimizer.load_state_dict(extras["optimizer"])
        restore_rng(extras["torch_rng"], extras["cuda_rng"])
    return read_state(checkpoint)


def restore_rng(torch_rng: torch.Tensor, cuda_rng: list[torch.Tensor]) -> None:
    """Put the random number generators back where the checkpoint left them."""
    # The checkpoint file is loaded onto the model's device, which moves these
    # states to the GPU too. PyTorch only accepts them as CPU byte tensors.
    torch.set_rng_state(torch_rng.cpu())
    if not cuda_rng or not torch.cuda.is_available():
        return
    states = [state.cpu() for state in cuda_rng]
    # A runtime with a different number of GPUs keeps its own fresh states.
    if len(states) == torch.cuda.device_count():
        torch.cuda.set_rng_state_all(states)
