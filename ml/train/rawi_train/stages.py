"""The steps the notebook launches, each run as its own process.

Running a step as a separate process means a resume really starts from what
is on disk, and the GPU is empty again when the step ends.
"""

from __future__ import annotations

import json
import os
import statistics
import time
from collections.abc import Sequence
from pathlib import Path

import numpy as np
import torch

from rawi_train.adapters import Adapter, load_adapter
from rawi_train.checkpoint import free_folder, latest_checkpoint, load_checkpoint
from rawi_train.config import (
    BASES,
    MAX_CLIP_SECONDS,
    READ_TOKEN_ENV,
    SAMPLE_RATE,
    BaseSpec,
)
from rawi_train.data import Clip, ClipStore
from rawi_train.hub import (
    SERVING_DTYPES,
    push_to_scratch,
    scratch_hub,
    to_serving_precision,
)
from rawi_train.trainer import CHECKPOINTS, Settings, Trainer

# Worst case clips are a little under the limit the Cohere processor accepts.
_STRESS_SECONDS = MAX_CLIP_SECONDS - 0.5
_STRESS_CHARACTERS = 280


def pick_device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def describe_device(device: torch.device) -> dict[str, object]:
    if device.type != "cuda":
        return {"device": "cpu"}
    total = torch.cuda.get_device_properties(0).total_memory
    return {
        "device": torch.cuda.get_device_name(0),
        "gpu_total_gb": round(total / 1e9, 1),
    }


def _peak_gb(device: torch.device) -> float | None:
    if device.type != "cuda":
        return None
    return round(torch.cuda.max_memory_allocated() / 1e9, 2)


def _load(base: BaseSpec, model_ref: str | None) -> Adapter:
    reference = model_ref or base.model_id
    local = Path(reference).is_dir()
    return load_adapter(
        base.kind,
        reference,
        revision=None if local else base.revision,
        token=os.environ.get(READ_TOKEN_ENV) or None,
    )


def worst_case_clips(clips: Sequence[Clip], batch_size: int) -> list[Clip]:
    """A batch of the longest clips training can meet, built by repeating clips."""
    length = int(_STRESS_SECONDS * SAMPLE_RATE)
    worst = []
    for index in range(batch_size):
        clip = clips[index % len(clips)]
        repeats = -(-length // len(clip.audio))
        audio = np.tile(clip.audio, repeats)[:length]
        words = (clip.text + " ") * (-(-_STRESS_CHARACTERS // (len(clip.text) + 1)))
        text = words[:_STRESS_CHARACTERS].rsplit(" ", 1)[0]
        worst.append(
            Clip(id=f"stress-{index}", source="stress", audio=audio, text=text)
        )
    return worst


def _time_passes(adapter: Adapter, clips: Sequence[Clip], passes: int) -> float:
    """Seconds for one forward and backward pass, without a weight update."""
    device = adapter.device
    batch = adapter.train_batch(clips)
    seconds = []
    for _ in range(passes):
        started = time.monotonic()
        adapter.loss(batch).backward()
        adapter.model.zero_grad(set_to_none=True)
        if device.type == "cuda":
            torch.cuda.synchronize()
        seconds.append(time.monotonic() - started)
    # The first pass pays one time start up costs, so it is left out.
    return round(statistics.median(seconds[1:] or seconds), 3)


def measure(
    adapter: Adapter, clips: Sequence[Clip], batch_size: int
) -> dict[str, object]:
    """Time a normal batch and a worst case batch, and read peak GPU memory."""
    device = adapter.device
    adapter.model.train()
    normal = [clips[index % len(clips)] for index in range(batch_size)]
    normal_seconds = _time_passes(adapter, normal, passes=3)
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats()
    worst_seconds = _time_passes(adapter, worst_case_clips(clips, batch_size), passes=3)
    return {
        "batch_size": batch_size,
        "seconds_per_step": normal_seconds,
        "mean_clip_seconds": round(float(np.mean([c.duration for c in normal])), 1),
        "worst_case_clip_seconds": _STRESS_SECONDS,
        "worst_case_seconds_per_step": worst_seconds,
        "worst_case_gpu_peak_gb": _peak_gb(device),
    }


def run_train(
    *,
    base_key: str,
    store_dir: Path,
    run_dir: Path,
    model_ref: str | None = None,
    max_steps: int | None = None,
    epochs: float = 1.0,
    batch_size: int | None = None,
    learning_rate: float | None = None,
    checkpoint_minutes: float = 20.0,
    workers: int = 0,
    fresh: bool = False,
    with_measure: bool = False,
) -> dict[str, object]:
    """Train one base on a clip store, resuming if the run folder has a checkpoint."""
    base = BASES[base_key]
    device = pick_device()
    store = ClipStore(store_dir)
    adapter = _load(base, model_ref).to(device)
    settings = Settings(
        base=base.key,
        model_ref=model_ref or base.model_id,
        revision=None if model_ref else base.revision,
        batch_size=batch_size or base.batch_size,
        learning_rate=learning_rate or base.learning_rate,
        epochs=epochs,
    )
    clip_ids = [record["id"] for record in store.records]
    trainer = Trainer(
        adapter, store, store.durations, clip_ids, settings, run_dir, workers=workers
    )
    if fresh and (run_dir / CHECKPOINTS).exists():
        free_folder(run_dir / CHECKPOINTS)
    trainer.resume()
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats()
    summary = trainer.run(max_steps=max_steps, checkpoint_minutes=checkpoint_minutes)
    summary.update(describe_device(device))
    summary["base"] = base.key
    summary["parameters"] = adapter.parameter_count()
    summary["all_weights_trained"] = all(
        parameter.requires_grad for parameter in adapter.model.parameters()
    )
    summary["gpu_peak_gb"] = _peak_gb(device)
    if with_measure:
        summary["measure"] = measure(adapter, store, settings.batch_size)
    return summary


def run_push_scratch(
    *,
    base_key: str,
    store_dir: Path,
    run_dir: Path,
    work_dir: Path,
    name: str,
    model_ref: str | None = None,
    hub_dir: Path | None = None,
) -> dict[str, object]:
    """Push the newest checkpoint of a run to the scratch repo.

    The pushed files are then loaded again and used to transcribe one clip,
    which proves that what is on the Hub is a working model.
    """
    base = BASES[base_key]
    checkpoint = latest_checkpoint(run_dir / CHECKPOINTS)
    if checkpoint is None:
        raise FileNotFoundError(f"There is no checkpoint in {run_dir}.")
    adapter = _load(base, model_ref)
    state = load_checkpoint(checkpoint, adapter.model)
    export = work_dir / "export" / name
    if export.exists():
        free_folder(export)
    adapter.save(export)
    del adapter
    to_serving_precision(export, SERVING_DTYPES[base.kind])

    device = pick_device()
    reloaded = load_adapter(base.kind, export).to(device)
    reloaded.model.eval()
    clip = ClipStore(store_dir)[0]
    transcript = reloaded.transcribe([clip.audio], max_new_tokens=32)[0]
    del reloaded

    started = time.monotonic()
    message = f"{name}: {base.label} at step {state['step']}"
    pushed = push_to_scratch(scratch_hub(hub_dir), export, name, message)
    pushed.update(
        base=base.key,
        step=state["step"],
        bytes=sum(path.stat().st_size for path in export.rglob("*") if path.is_file()),
        push_seconds=round(time.monotonic() - started, 1),
        reload_transcript_characters=len(transcript),
    )
    return pushed


def write_result(path: Path | None, result: dict[str, object]) -> None:
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(result, indent=2, ensure_ascii=False), "utf-8")
