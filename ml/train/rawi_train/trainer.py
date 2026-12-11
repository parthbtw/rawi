"""The training loop: full fine-tune, timed checkpoints and automatic resume.

Every weight is trained. The master weights are 32 bit and the maths runs in
bf16 on a GPU. A checkpoint with optimizer state is written when the timer
runs out and when the run stops, and a new run in the same folder carries on
from the newest checkpoint.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
import time
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

import torch
from torch.utils.data import DataLoader, Dataset

from rawi_train.adapters import Adapter, Batch
from rawi_train.checkpoint import (
    folder_bytes,
    latest_checkpoint,
    load_checkpoint,
    read_state,
    save_checkpoint,
)
from rawi_train.data import Clip

CHECKPOINTS = "checkpoints"
TRAIN_LOG = "train_log.jsonl"
# Batches are built from clips of similar length, so little padding is wasted.
_POOL_BATCHES = 20


class ResumeMismatchError(RuntimeError):
    """Raised when a run folder holds a checkpoint of a different run."""


@dataclass(frozen=True)
class Settings:
    """Everything that defines a run. A resume must match all of it."""

    base: str
    model_ref: str
    revision: str | None
    seed: int = 20261211
    batch_size: int = 16
    learning_rate: float = 1e-5
    weight_decay: float = 0.0
    warmup_steps: int = 0
    epochs: float = 1.0
    grad_clip: float = 1.0

    def fingerprint(self, clip_ids: Sequence[str]) -> str:
        """A short hash of the settings and of the exact training clips."""
        clips = hashlib.sha256("\n".join(clip_ids).encode()).hexdigest()
        text = json.dumps({**asdict(self), "clips": clips}, sort_keys=True)
        return hashlib.sha256(text.encode()).hexdigest()[:16]


def learning_rate_at(step: int, total_steps: int, settings: Settings) -> float:
    """Linear warm up, then a straight line down to a tenth of the peak."""
    peak = settings.learning_rate
    if step < settings.warmup_steps:
        return peak * (step + 1) / settings.warmup_steps
    span = max(1, total_steps - settings.warmup_steps)
    done = min(1.0, (step - settings.warmup_steps) / span)
    return peak * (1.0 - 0.9 * done)


def epoch_batches(
    durations: Sequence[float], batch_size: int, seed: int, epoch: int
) -> list[list[int]]:
    """The batches of one epoch, as lists of clip positions.

    The order depends only on the seed and the epoch number, so a resumed run
    sees exactly the batches the first run would have seen.
    """
    rng = random.Random(f"{seed}:{epoch}")
    order = list(range(len(durations)))
    rng.shuffle(order)
    pool = batch_size * _POOL_BATCHES
    batches: list[list[int]] = []
    for start in range(0, len(order), pool):
        chunk = sorted(order[start : start + pool], key=lambda index: durations[index])
        batches.extend(
            chunk[index : index + batch_size]
            for index in range(0, len(chunk), batch_size)
        )
    rng.shuffle(batches)
    return batches


class _BatchDataset(Dataset):
    """Builds one ready batch per item, so loader workers do the heavy part."""

    def __init__(
        self,
        clips: Sequence[Clip],
        batches: Sequence[Sequence[int]],
        collate: Callable[[Sequence[Clip]], Batch],
    ) -> None:
        self.clips = clips
        self.batches = batches
        self.collate = collate

    def __len__(self) -> int:
        return len(self.batches)

    def __getitem__(self, index: int) -> Batch:
        return self.collate([self.clips[position] for position in self.batches[index]])


class Trainer:
    def __init__(
        self,
        adapter: Adapter,
        clips: Sequence[Clip],
        durations: Sequence[float],
        clip_ids: Sequence[str],
        settings: Settings,
        run_dir: Path,
        *,
        workers: int = 0,
        log: Callable[[str], None] = print,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.adapter = adapter
        self.clips = clips
        self.durations = list(durations)
        self.settings = settings
        self.run_dir = run_dir
        self.workers = workers
        self.log = log
        self.clock = clock
        self.fingerprint = settings.fingerprint(clip_ids)
        self.optimizer = torch.optim.AdamW(
            adapter.model.parameters(),
            lr=settings.learning_rate,
            weight_decay=settings.weight_decay,
        )
        self.steps_per_epoch = math.ceil(len(clips) / settings.batch_size)
        self.total_steps = max(1, round(settings.epochs * self.steps_per_epoch))
        self.step = 0
        self.resumed_from: int | None = None
        self.last_checkpoint: dict[str, object] | None = None
        self.losses: list[float] = []

    @property
    def checkpoint_root(self) -> Path:
        return self.run_dir / CHECKPOINTS

    def resume(self) -> bool:
        """Carry on from the newest checkpoint in the run folder, if any."""
        checkpoint = latest_checkpoint(self.checkpoint_root)
        if checkpoint is None:
            return False
        saved = read_state(checkpoint)
        if saved.get("fingerprint") != self.fingerprint:
            raise ResumeMismatchError(
                f"{checkpoint} was written by a run with other settings or other "
                "training clips. Use a new run name, or pass --fresh to start "
                "this run again from the base model."
            )
        load_checkpoint(checkpoint, self.adapter.model, self.optimizer)
        self.step = int(saved["step"])
        self.resumed_from = self.step
        self.log(f"Resumed from the checkpoint at step {self.step}.")
        return True

    def save(self) -> Path:
        """Write a resume checkpoint with optimizer state."""
        started = self.clock()
        state = {
            "fingerprint": self.fingerprint,
            "settings": asdict(self.settings),
            "total_steps": self.total_steps,
            "steps_per_epoch": self.steps_per_epoch,
        }
        folder = save_checkpoint(
            self.checkpoint_root, self.step, self.adapter.model, self.optimizer, state
        )
        self.last_checkpoint = {
            "path": str(folder),
            "step": self.step,
            "bytes": folder_bytes(folder),
            "seconds": round(self.clock() - started, 1),
        }
        size = self.last_checkpoint["bytes"] / 1e9
        self.log(
            f"Saved the checkpoint of step {self.step} "
            f"({size:.2f} GB in {self.last_checkpoint['seconds']} s)."
        )
        return folder

    def _loader(self, epoch: int, first_batch: int) -> DataLoader:
        batches = epoch_batches(
            self.durations, self.settings.batch_size, self.settings.seed, epoch
        )
        dataset = _BatchDataset(
            self.clips, batches[first_batch:], self.adapter.collator
        )
        return DataLoader(
            dataset, batch_size=None, shuffle=False, num_workers=self.workers
        )

    def _update(self, batch: Batch) -> float:
        rate = learning_rate_at(self.step, self.total_steps, self.settings)
        for group in self.optimizer.param_groups:
            group["lr"] = rate
        loss = self.adapter.loss(batch)
        if not torch.isfinite(loss):
            raise FloatingPointError(f"The loss is {loss.item()} at step {self.step}.")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(
            self.adapter.model.parameters(), self.settings.grad_clip
        )
        self.optimizer.step()
        self.optimizer.zero_grad(set_to_none=True)
        return float(loss.item())

    def run(
        self, max_steps: int | None = None, checkpoint_minutes: float = 20.0
    ) -> dict[str, object]:
        """Train until the planned steps or `max_steps` are done."""
        stop_at = (
            self.total_steps if max_steps is None else min(max_steps, self.total_steps)
        )
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.adapter.model.train()
        last_save = self.clock()
        started = self.clock()
        with (self.run_dir / TRAIN_LOG).open("a", encoding="utf-8") as log_file:
            while self.step < stop_at:
                epoch, first_batch = divmod(self.step, self.steps_per_epoch)
                for batch in self._loader(epoch, first_batch):
                    step_started = self.clock()
                    loss = self._update(batch)
                    self.step += 1
                    self.losses.append(loss)
                    record = {
                        "step": self.step,
                        "epoch": epoch,
                        "loss": round(loss, 5),
                        "seconds": round(self.clock() - step_started, 3),
                    }
                    log_file.write(json.dumps(record) + "\n")
                    log_file.flush()
                    self.log(
                        f"step {self.step}/{self.total_steps} "
                        f"loss {loss:.4f} ({record['seconds']} s)"
                    )
                    if self.step >= stop_at:
                        break
                    if self.clock() - last_save >= checkpoint_minutes * 60:
                        self.save()
                        last_save = self.clock()
        if self.losses or self.last_checkpoint is None:
            self.save()
        return {
            "step": self.step,
            "total_steps": self.total_steps,
            "steps_per_epoch": self.steps_per_epoch,
            "resumed_from": self.resumed_from,
            "losses": [round(loss, 5) for loss in self.losses],
            "train_seconds": round(self.clock() - started, 1),
            "checkpoint": self.last_checkpoint,
        }
