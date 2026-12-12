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
import shutil
import time
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

import torch
from torch.utils.data import DataLoader, Dataset

from rawi_train import heritage, pause_check, selection
from rawi_train.adapters import Adapter, Batch
from rawi_train.augment import NoisyClips
from rawi_train.checkpoint import (
    NoSpaceError,
    file_sizes,
    folder_bytes,
    free_folder,
    latest_checkpoint,
    load_checkpoint,
    prune_checkpoints,
    read_state,
    save_checkpoint,
    sizes_match,
)
from rawi_train.data import Clip
from rawi_train.evaluate import by_the_rule, step_outputs
from rawi_train.heritage import HeritageScores
from rawi_train.pause_check import PauseScores
from rawi_train.pauses import PausedClips, epoch_seconds

CHECKPOINTS = "checkpoints"
TRAIN_LOG = "train_log.jsonl"
METRICS = "metrics.jsonl"
BEST = "best.json"
PREVIOUS_BEST = "best-previous.json"
BEST_SLOTS = ("best-a", "best-b")
_WEIGHTS = "model.safetensors"
# Google Drive uploads in the background. The checkpoint before the newest
# one is kept this long, so a disconnect during the upload loses nothing.
GRACE_MINUTES = 10.0
DevScores = dict[str, dict[str, float]]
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
    # The share of the planned steps spent warming the learning rate up.
    warmup_ratio: float = 0.1
    epochs: float = 1.0
    grad_clip: float = 1.0
    # The sources trained on, which is where the Casablanca switch shows.
    sources: tuple[str, ...] = ()
    # Festival noise on training clips, on or off.
    noise: bool = False
    # How often an epoch stops to score the dev slices.
    evals_per_epoch: int = 2
    # Waits, quieter speech and speech free clips in training, on or off.
    pauses: bool = False

    def fingerprint(self, clip_ids: Sequence[str]) -> str:
        """A short hash of the settings and of the exact training clips."""
        clips = hashlib.sha256("\n".join(clip_ids).encode()).hexdigest()
        fields = asdict(self)
        if not self.pauses:
            # A run without pauses keeps the fingerprint it had before the
            # switch existed, so the runs made then are still recognised.
            del fields["pauses"]
        text = json.dumps({**fields, "clips": clips}, sort_keys=True)
        return hashlib.sha256(text.encode()).hexdigest()[:16]


def learning_rate_at(step: int, total_steps: int, settings: Settings) -> float:
    """Linear warm up, then a straight line down to a tenth of the peak."""
    peak = settings.learning_rate
    warmup = round(settings.warmup_ratio * total_steps)
    if step < warmup:
        return peak * (step + 1) / warmup
    span = max(1, total_steps - warmup)
    done = min(1.0, (step - warmup) / span)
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
        evaluator: Callable[[Adapter, Path], DevScores] | None = None,
        pause_checker: Callable[[Adapter, Path], PauseScores] | None = None,
        pause_word_limit: int = pause_check.WORD_LIMIT,
        heritage_dev: Callable[[Adapter, Path], HeritageScores] | None = None,
        log: Callable[[str], None] = print,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.evaluator = evaluator
        # With a pause checker, only a checkpoint that passes the pause gate
        # is kept. Without one (the early check, some tests) there is no gate.
        self.pause_checker = pause_checker
        self.pause_word_limit = pause_word_limit
        # The heritage dev slice is a report. Its numbers are recorded and
        # shown, and neither the rule nor the gate reads them.
        self.heritage_dev = heritage_dev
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
        self.metrics: list[dict[str, object]] = []
        self.best: dict[str, object] | None = None

    @property
    def checkpoint_root(self) -> Path:
        return self.run_dir / CHECKPOINTS

    @property
    def casablanca_on(self) -> bool:
        return selection.CASABLANCA in self.settings.sources

    def _read_records(self) -> None:
        """Pick up the dev scores and the best checkpoint of an earlier process."""
        metrics, best = self.run_dir / METRICS, self.run_dir / BEST
        if metrics.is_file():
            lines = metrics.read_text(encoding="utf-8").splitlines()
            self.metrics = [json.loads(line) for line in lines if line.strip()]
        self.best = self._whole_best(best) or self._whole_best(
            self.run_dir / PREVIOUS_BEST
        )
        records = [*self.metrics, *([self.best] if self.best else [])]
        if any(record.get("fingerprint") != self.fingerprint for record in records):
            raise ResumeMismatchError(
                f"{self.run_dir} holds dev scores of a run with other settings or "
                "other training clips. Use a new run name, or pass --fresh."
            )
        # A run that was cut off before the rule read the joined WER carries
        # on under the rule as it is now.
        self.metrics = [by_the_rule(entry, self.run_dir) for entry in self.metrics]
        if self.best:
            self.best = by_the_rule(self.best, self.run_dir)

    def _whole_best(self, path: Path) -> dict[str, object] | None:
        """The best checkpoint a record names, if its files are all there.

        A disconnect can leave the record on Drive before the weights. Then
        the best checkpoint before it is used, which is kept for this case.
        """
        if not path.is_file():
            return None
        record = json.loads(path.read_text(encoding="utf-8"))
        folder = self.run_dir / str(record.get("folder"))
        if sizes_match(folder, record.get("files")):
            return record
        self.log(f"The checkpoint named in {path.name} is not whole. Skipping it.")
        return None

    def evaluate(self) -> None:
        """Score the model on the dev slices and keep it if it is the best so far.

        Step 0 is the unchanged base model. It is scored for comparison and is
        never a candidate, because the winner must be a fine-tuned checkpoint.

        With a pause checker the pause check runs here too, and a step that
        fails the pause gate is recorded and is not kept.
        """
        if self.evaluator is None or any(
            record["step"] == self.step for record in self.metrics
        ):
            return
        started = self.clock()
        outputs = step_outputs(self.run_dir, self.step)
        scores = self.evaluator(self.adapter, outputs)
        entry = selection.candidate(
            step=self.step, dev_scores=scores, casablanca_on=self.casablanca_on
        )
        if self.pause_checker is not None:
            entry[pause_check.CHECK] = self.pause_checker(self.adapter, outputs)
            if self.step > 0:
                entry[pause_check.GATE] = pause_check.gate(
                    entry[pause_check.CHECK],
                    self._unchanged_pause_check(),
                    self.pause_word_limit,
                )
        if self.heritage_dev is not None:
            entry[heritage.REPORT] = self.heritage_dev(self.adapter, outputs)
        entry["seconds"] = round(self.clock() - started, 1)
        entry["fingerprint"] = self.fingerprint
        self.metrics.append(entry)
        with (self.run_dir / METRICS).open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")
        shown = ", ".join(
            f"{name} WER {score[selection.JOINED_WER]} "
            f"(plain {score['wer']}) CER {score[selection.JOINED_CER]}"
            for name, score in scores.items()
        )
        self.log(f"dev at step {self.step}: {shown}")
        if self.pause_checker is not None:
            paused = pause_check.shown(entry[pause_check.CHECK])
            self.log(f"pause check at step {self.step}: {paused}")
        if self.heritage_dev is not None:
            reported = heritage.shown(entry[heritage.REPORT])
            self.log(f"heritage dev at step {self.step}: {reported}")
        if self.step == 0:
            return
        rival = self.best
        if self.pause_checker is not None:
            if not pause_check.passed(entry):
                failed = ", ".join(entry[pause_check.GATE]["failed"])
                self.log(
                    f"Step {self.step} failed the pause gate ({failed}), "
                    "so it is not a candidate and its weights are not kept."
                )
                return
            # A best checkpoint kept before the gate existed is no rival.
            rival = self.best if pause_check.passed(self.best) else None
        if rival is None or selection.pick([rival, entry]) is entry:
            self._keep_best(entry)

    def _unchanged_pause_check(self) -> PauseScores | None:
        """The pause check of the base model, taken at step 0 of this run."""
        for record in self.metrics:
            if record["step"] == 0:
                return record.get(pause_check.CHECK)
        return None

    def _keep_best(self, entry: dict[str, object]) -> None:
        # Two slots: the best checkpoint and the best before it. The new best
        # overwrites the older of the two and is announced in best.json only
        # when it is whole, so a disconnect never leaves the run without one.
        used = self.best["folder"] if self.best else None
        slot = next(name for name in BEST_SLOTS if name != used)
        folder = self.run_dir / slot
        if self.best:
            self._write_record(PREVIOUS_BEST, self.best)
        if folder.exists():
            free_folder(folder)
        weights = sum(
            parameter.numel() * parameter.element_size()
            for parameter in self.adapter.model.parameters()
        )
        free = shutil.disk_usage(self.run_dir).free
        if free < 1.05 * weights:
            raise NoSpaceError(
                f"{self.run_dir} has {free / 1e9:.1f} GB free and the best "
                f"checkpoint needs about {weights / 1e9:.1f} GB. Free up space "
                "there and start the run again: it resumes where it stopped."
            )
        self.adapter.save(folder)
        files = file_sizes(folder, (_WEIGHTS,))
        self.best = {**entry, "folder": slot, "files": files}
        self._write_record(BEST, self.best)
        self.log(
            f"New best checkpoint: step {self.step}, "
            f"selection score {entry['selection_score']:.2f}."
        )

    def _write_record(self, name: str, record: dict[str, object]) -> None:
        temporary = self.run_dir / f"{name}.new"
        temporary.write_text(json.dumps(record, indent=2), encoding="utf-8")
        temporary.replace(self.run_dir / name)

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
        self._read_records()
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
        seed = self.settings.seed
        durations: Sequence[float] = self.durations
        if self.settings.pauses:
            # Batches are built from the lengths the clips have with pauses.
            durations = epoch_seconds(self.durations, seed, epoch)
        batches = epoch_batches(durations, self.settings.batch_size, seed, epoch)
        clips = self.clips
        if self.settings.noise:
            clips = NoisyClips(clips, seed, epoch)
        if self.settings.pauses:
            clips = PausedClips(clips, self.durations, seed, epoch)
        dataset = _BatchDataset(clips, batches[first_batch:], self.adapter.collator)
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

    def _eval_due(self) -> bool:
        """Dev scoring happens before the first step, at even points inside
        every epoch, at the end of every epoch and at the last step."""
        per_epoch = max(1, self.settings.evals_per_epoch)
        marks = {
            round(part * self.steps_per_epoch / per_epoch) % self.steps_per_epoch
            for part in range(1, per_epoch + 1)
        }
        return (
            self.step % self.steps_per_epoch in marks or self.step == self.total_steps
        )

    def _scoring_seconds(self) -> float:
        """How long the dev pass due at this step is expected to take.

        It is the longest dev pass of the run so far, and 0 when no dev pass
        will run at this step.
        """
        if self.evaluator is None or not self._eval_due():
            return 0.0
        if any(record["step"] == self.step for record in self.metrics):
            return 0.0
        return max(
            (float(record.get("seconds", 0.0)) for record in self.metrics),
            default=0.0,
        )

    def run(
        self, max_steps: int | None = None, checkpoint_minutes: float = 25.0
    ) -> dict[str, object]:
        """Train until the planned steps or `max_steps` are done.

        A resume checkpoint is started every `checkpoint_minutes`. When a dev
        scoring pass would carry the timer past that, the checkpoint is
        written before the pass, so scoring does not stretch the interval.
        """
        stop_at = (
            self.total_steps if max_steps is None else min(max_steps, self.total_steps)
        )
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.adapter.model.train()
        last_save = self.clock()
        prune_at: float | None = None
        started = self.clock()
        if self.resumed_from is None:
            self._read_records()
        with (self.run_dir / TRAIN_LOG).open("a", encoding="utf-8") as log_file:
            # Covers the unchanged base at step 0, and a run that was cut off
            # between the last step of an epoch and its dev scoring.
            if self._eval_due():
                self.evaluate()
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
                    scoring = self._scoring_seconds()
                    waited = self.clock() - last_save
                    if scoring and waited + scoring >= checkpoint_minutes * 60:
                        # The dev pass due now would end after the interval,
                        # so the checkpoint is written first.
                        last_save = self.clock()
                        self.save()
                        prune_at = self.clock() + GRACE_MINUTES * 60
                    if self._eval_due():
                        self.evaluate()
                    if self.step >= stop_at:
                        break
                    if prune_at is not None and self.clock() >= prune_at:
                        prune_checkpoints(self.checkpoint_root)
                        prune_at = None
                    if self.clock() - last_save >= checkpoint_minutes * 60:
                        # The timer runs from the start of a save, so saves
                        # begin no further apart than the interval.
                        last_save = self.clock()
                        self.save()
                        prune_at = self.clock() + GRACE_MINUTES * 60
        # A finished run that kept a best checkpoint needs no resume point,
        # and neither does one in which no step passed the pause gate.
        finished = self.step >= self.total_steps
        saved_here = bool(
            self.last_checkpoint and self.last_checkpoint["step"] == self.step
        )
        settled = bool(self.best) or self.pause_checker is not None
        if not (finished and settled) and (
            (self.losses and not saved_here) or self.last_checkpoint is None
        ):
            self.save()
        return {
            "step": self.step,
            "total_steps": self.total_steps,
            "steps_per_epoch": self.steps_per_epoch,
            "finished": self.step >= self.total_steps,
            "resumed_from": self.resumed_from,
            "losses": [round(loss, 5) for loss in self.losses],
            "train_seconds": round(self.clock() - started, 1),
            "checkpoint": self.last_checkpoint,
            "metrics": self.metrics,
            "best": self.best,
        }
