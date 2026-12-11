"""The early check: ten minutes that prove a long run will not fail late.

For each base model it does one weight update on a few real clips, saves a
checkpoint with optimizer state, resumes from it in a new process, does a
second update, measures speed and memory, and pushes the result to the
private scratch repo. Token and Drive problems are checked first, before any
model is downloaded.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from collections.abc import Sequence
from importlib import metadata
from pathlib import Path

from rawi_train.checkpoint import free_folder
from rawi_train.config import BASES, SCRATCH_REPO
from rawi_train.data import sample_clips, save_store
from rawi_train.hub import check_scratch_token, push_to_scratch, scratch_hub
from rawi_train.tiny import build_tiny
from rawi_train.trainer import CHECKPOINTS

REPORT = "early_check_report.json"
REPORT_START = "===== RAWI EARLY CHECK REPORT: COPY FROM HERE ====="
REPORT_END = "===== END OF REPORT ====="
# Roughly how many clips one epoch of the first full run trains on, used only
# for the time estimate: Mixat train plus Casablanca, minus the dev slices.
_EPOCH_CLIPS = 3200
_LIBRARIES = ("torch", "transformers", "datasets", "huggingface_hub", "safetensors")


class StageError(RuntimeError):
    """Raised when one step of the early check fails."""


def _versions() -> dict[str, str]:
    found = {}
    for name in _LIBRARIES:
        try:
            found[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            found[name] = "missing"
    return found


def _stage(arguments: Sequence[object], result_path: Path) -> dict[str, object]:
    """Run one step as its own process and return the result it wrote."""
    result_path.unlink(missing_ok=True)
    command = [sys.executable, "-u", "-m", "rawi_train", *map(str, arguments)]
    command += ["--result", str(result_path)]
    process = subprocess.run(command, cwd=Path(__file__).resolve().parents[1])
    if process.returncode != 0 or not result_path.is_file():
        raise StageError(f"The step `{arguments[0]}` stopped with an error.")
    return json.loads(result_path.read_text(encoding="utf-8"))


def _check_base(
    base_key: str,
    *,
    store: Path,
    work_dir: Path,
    run_dir: Path,
    dry_run: bool,
    hub_dir: Path | None,
) -> dict[str, object]:
    base = BASES[base_key]
    results = work_dir / "results"
    shared: list[object] = ["--base", base.key, "--store", store, "--run-dir", run_dir]
    if dry_run:
        tiny = build_tiny(base, work_dir / "tiny" / base.key)
        shared += ["--model-ref", tiny, "--batch-size", 4]
    # A plan of many steps, of which the first process is allowed one and
    # the second process two, the way a disconnect would cut a real run.
    plan = ["--epochs", 10, "--checkpoint-minutes", 20]

    print(f"\n[{base.label}] one weight update, then save a checkpoint", flush=True)
    first = _stage(
        ["train", *shared, *plan, "--max-steps", 1, "--fresh"],
        results / f"{base.key}-first.json",
    )
    print(f"\n[{base.label}] resume in a new process and update again", flush=True)
    second = _stage(
        ["train", *shared, *plan, "--max-steps", 2, "--measure"],
        results / f"{base.key}-second.json",
    )
    if second["resumed_from"] != 1 or second["step"] != 2:
        raise StageError("The second process did not resume from the checkpoint.")

    print(f"\n[{base.label}] push to {SCRATCH_REPO}", flush=True)
    push_arguments = ["push-scratch", *shared[:6], "--work-dir", work_dir]
    push_arguments += ["--name", f"early-check/{base.key}"]
    if dry_run:
        push_arguments += ["--model-ref", shared[7]]
    if hub_dir is not None:
        push_arguments += ["--hub-dir", hub_dir]
    pushed = _stage(push_arguments, results / f"{base.key}-push.json")
    # The checkpoint has done its job. Removing it gives Drive its space back.
    free_folder(run_dir / CHECKPOINTS)

    measure = second["measure"]
    steps_per_epoch = -(-_EPOCH_CLIPS // int(measure["batch_size"]))
    return {
        "status": "ok",
        "model_id": base.model_id,
        "revision": base.revision,
        "parameters": first["parameters"],
        "all_weights_trained": first["all_weights_trained"],
        "device": first.get("device"),
        "gpu_total_gb": first.get("gpu_total_gb"),
        "loss_first_update": first["losses"][0],
        "loss_second_update": second["losses"][0],
        "resumed_from_step": second["resumed_from"],
        "checkpoint_gb": round(first["checkpoint"]["bytes"] / 1e9, 2),
        "checkpoint_save_seconds": first["checkpoint"]["seconds"],
        "measure": measure,
        "estimated_minutes_per_epoch": round(
            steps_per_epoch * float(measure["seconds_per_step"]) / 60, 1
        ),
        "pushed": pushed,
    }


def _print_summary(report: dict[str, object]) -> None:
    print("\nEarly check summary")
    for key, entry in report["bases"].items():
        label = BASES[key].label
        if entry["status"] != "ok":
            print(f"- {label}: FAILED. {entry['error']}")
            continue
        measure = entry["measure"]
        peak = measure["worst_case_gpu_peak_gb"]
        memory = "not measured on a CPU" if peak is None else f"{peak} GB"
        print(
            f"- {label}: ok. Updated, saved ({entry['checkpoint_gb']} GB in "
            f"{entry['checkpoint_save_seconds']} s), resumed from step "
            f"{entry['resumed_from_step']}, pushed revision "
            f"{entry['pushed']['revision']}.\n"
            f"  Peak GPU memory on the longest clips: {memory}. "
            f"About {entry['estimated_minutes_per_epoch']} minutes per epoch."
        )
    print(f"\n{REPORT_START}")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print(REPORT_END)


def run_early_check(
    *,
    base_keys: Sequence[str],
    work_dir: Path,
    drive_dir: Path,
    clip_count: int = 16,
    dry_run: bool = False,
    hub_dir: Path | None = None,
) -> int:
    """Run the early check for each base. Returns 0 when every base passed."""
    started = time.monotonic()
    work_dir.mkdir(parents=True, exist_ok=True)
    check_dir = drive_dir / "early-check"
    check_dir.mkdir(parents=True, exist_ok=True)
    report: dict[str, object] = {
        "dry_run": dry_run,
        "libraries": _versions(),
        "drive_free_gb": round(shutil.disk_usage(check_dir).free / 1e9, 1),
        "bases": {},
    }

    # Cheap checks first: the token and a small write to the scratch repo.
    print(f"Checking the token for {SCRATCH_REPO}", flush=True)
    hub = scratch_hub(hub_dir)
    report["token_reach"] = check_scratch_token(hub)
    note = work_dir / "token-check"
    note.mkdir(parents=True, exist_ok=True)
    (note / "token-check.txt").write_text("The scratch token can write here.\n")
    push_to_scratch(hub, note, "early-check/token-check", "early check: token")
    print("The scratch token works.", flush=True)

    store = work_dir / "early-check-clips"
    if dry_run:
        save_store(store, sample_clips(8))
        report["clips"] = 8
    else:
        print(f"Reading {clip_count} clips of Mixat train", flush=True)
        fetch = ["fetch-clips", "--source", "mixat_train", "--count", clip_count]
        fetched = _stage(
            [*fetch, "--store", store], work_dir / "results" / "clips.json"
        )
        report["clips"] = fetched["clips"]

    for key in base_keys:
        try:
            entry = _check_base(
                key,
                store=store,
                work_dir=work_dir,
                run_dir=check_dir / key,
                dry_run=dry_run,
                hub_dir=hub_dir,
            )
        except Exception as error:
            entry = {"status": "failed", "error": f"{type(error).__name__}: {error}"}
        report["bases"][key] = entry

    report["minutes"] = round((time.monotonic() - started) / 60, 1)
    (check_dir / REPORT).write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    _print_summary(report)
    passed = all(entry["status"] == "ok" for entry in report["bases"].values())
    return 0 if passed else 1
