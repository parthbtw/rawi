"""The steps the notebook launches, each run as its own process.

Running a step as a separate process means a resume really starts from what
is on disk, and the GPU is empty again when the step ends.
"""

from __future__ import annotations

import json
import os
import statistics
import time
from collections.abc import Mapping, Sequence
from dataclasses import asdict
from pathlib import Path

import numpy as np
import torch

from rawi_train import heritage, pause_check, selection
from rawi_train.adapters import Adapter, load_adapter
from rawi_train.checkpoint import free_folder, latest_checkpoint, load_checkpoint
from rawi_train.config import (
    BASES,
    MAX_CLIP_SECONDS,
    READ_TOKEN_ENV,
    SAMPLE_RATE,
    SOURCES,
    BaseSpec,
)
from rawi_train.data import MANIFEST, Clip, ClipGroup, ClipStore
from rawi_train.evaluate import DEV_OUTPUTS, MAX_NEW_TOKENS, by_the_rule, evaluate_dev
from rawi_train.hub import (
    SERVING_DTYPES,
    check_winner_token,
    push_to_scratch,
    push_winner,
    scratch_hub,
    to_serving_precision,
    winner_hub,
)
from rawi_train.prepare import prepare_source, store_path, whisper_label_check
from rawi_train.trainer import (
    BEST,
    BEST_SLOTS,
    CHECKPOINTS,
    METRICS,
    PREVIOUS_BEST,
    TRAIN_LOG,
    Settings,
    Trainer,
)

RUNS = "runs"
RUN = "run.json"
SELECTION = "selection.json"
WINNER = "winner.json"
# What a run leaves in its folder. `--fresh` removes these and nothing else.
_RUN_FILES = (
    CHECKPOINTS,
    DEV_OUTPUTS,
    *BEST_SLOTS,
    BEST,
    PREVIOUS_BEST,
    METRICS,
    TRAIN_LOG,
    RUN,
)
# The exported winner must score within this many WER points of the score it
# was chosen with. A larger gap means the half precision export is broken.
EXPORT_TOLERANCE = 1.0

NOTHING_KEPT = "No checkpoint passed the pause gate, so none was kept."
NO_WINNER = (
    "No winner yet: no kept checkpoint passes the pause gate and the heritage "
    "gate. A run made before the pause gate has no pause check and cannot be "
    "a candidate."
)
REAL_PUSH_LIMIT = (
    "Nothing was pushed: a push to the real winner repo always uses the word "
    f"limit of the pause gate, {pause_check.WORD_LIMIT}. Another limit is for "
    "dry runs only, which push to a local folder (--hub-dir)."
)
WINNER_START = "===== RAWI WINNER: COPY FROM HERE ====="
WINNER_END = "===== END OF WINNER ====="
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


def run_prepare(
    *,
    stores_dir: Path,
    source_keys: Sequence[str] = tuple(SOURCES),
    sample: bool = False,
    heritage_dir: Path | None = None,
) -> dict[str, object]:
    """Build the train and dev stores of each source.

    With `heritage_dir`, the folder the heritage notebook saved its training
    clips in, the heritage stores are built too. A dry run builds them from
    made up audio.
    """
    token = os.environ.get(READ_TOKEN_ENV) or None
    too_long = whisper_label_check(token)
    report: dict[str, object] = {}
    for key in source_keys:
        print(f"Preparing {SOURCES[key].label}", flush=True)
        entry = prepare_source(
            key, stores_dir, sample=sample, token=token, too_long=too_long
        )
        report[key] = entry
        note = " (already built)" if entry["reused"] else ""
        print(
            f"  {entry['rows']} rows: {entry['train']} train clips "
            f"({entry['train_hours']} h), {entry['dev']} dev clips "
            f"({entry['dev_hours']} h). Left out: {entry['extra_speech']} with "
            f"more speech than their transcript, {entry['unusable']} unusable, "
            f"{entry['too_long']} with a transcript too long for Whisper, "
            f"{entry['not_screened']} not screened.{note}",
            flush=True,
        )
    if sample or heritage_dir is not None:
        print(f"Preparing {heritage.LABEL}", flush=True)
        entry = heritage.prepare(
            stores_dir, heritage_dir, sample_run=sample, too_long=too_long
        )
        report[heritage.SOURCE] = entry
        note = " (already built)" if entry["reused"] else ""
        print(
            f"  {entry['clips']} clips: {entry['train']} train clips "
            f"({entry['train_hours']} h), {entry['dev']} dev clips of "
            f"{entry['dev_sentences']} held out sentences "
            f"({entry['dev_hours']} h). Left out: {entry['too_long']} with a "
            f"transcript too long for Whisper.{note}",
            flush=True,
        )
    else:
        print(
            f"{heritage.LABEL}: not prepared, because no --heritage-dir was "
            "given. Runs cannot use --heritage on and report no heritage dev "
            "slice.",
            flush=True,
        )
    return report


def clear_run(run_dir: Path) -> None:
    """Remove what a run wrote in its folder, and nothing else that is there."""
    for name in _RUN_FILES:
        path = run_dir / name
        if path.is_dir():
            free_folder(path)
        else:
            path.unlink(missing_ok=True)


def _read_json(path: Path) -> dict[str, object] | None:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, record: Mapping[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".new")
    temporary.write_text(
        json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    temporary.replace(path)


def _check_labels(adapter: Adapter, clips: ClipGroup | ClipStore) -> None:
    """Stop before training if a transcript is too long for the model."""
    texts = [record["text"] for store in _stores(clips) for record in store.records]
    ids = [record["id"] for store in _stores(clips) for record in store.records]
    too_long = adapter.too_long(texts)
    if too_long:
        named = [ids[index] for index in too_long[:5]]
        raise ValueError(
            f"{len(too_long)} training transcripts are longer than the model "
            f"accepts, for example {named}."
        )


def _has_store(stores_dir: Path, source_key: str, part: str) -> bool:
    return (store_path(stores_dir, source_key, part) / MANIFEST).is_file()


def _stores(clips: ClipGroup | ClipStore) -> list[ClipStore]:
    return clips.stores if isinstance(clips, ClipGroup) else [clips]


def run_train(
    *,
    base_key: str,
    run_dir: Path,
    store_dir: Path | None = None,
    stores_dir: Path | None = None,
    casablanca: bool = True,
    noise: bool = False,
    pauses: bool = False,
    heritage_on: bool = False,
    pause_word_limit: int = pause_check.WORD_LIMIT,
    model_ref: str | None = None,
    max_steps: int | None = None,
    epochs: float = 1.0,
    batch_size: int | None = None,
    learning_rate: float | None = None,
    evals_per_epoch: int = 2,
    dev_batch_size: int | None = None,
    dev_max_new_tokens: int = MAX_NEW_TOKENS,
    checkpoint_minutes: float = 25.0,
    workers: int = 0,
    fresh: bool = False,
    with_measure: bool = False,
) -> dict[str, object]:
    """Train one base, resuming if the run folder has a checkpoint.

    With `store_dir` it trains on that one store and scores nothing, which is
    what the early check needs. With `stores_dir` it is a full run: it trains
    on the train stores of Mixat (and of Casablanca when the switch is on,
    and of the synthetic heritage set when that switch is on), scores both
    dev slices as it goes, runs the pause check beside them and keeps the
    best checkpoint among those that pass the pause gate. When the heritage
    stores were prepared, every dev pass also reports the heritage dev slice,
    whether or not the run trains on heritage clips. Inside the run that
    report decides nothing. The selection reads it for the heritage gate.
    """
    if (store_dir is None) == (stores_dir is None):
        raise ValueError("Give either one store or the folder of prepared stores.")
    base = BASES[base_key]
    device = pick_device()
    sources: tuple[str, ...] = ()
    if stores_dir is not None:
        sources = selection.rule_slices(casablanca)
        if heritage_on:
            if not _has_store(stores_dir, heritage.SOURCE, "train"):
                raise SystemExit(
                    "--heritage on needs the heritage stores. Run the prepare "
                    "step with --heritage-dir first."
                )
            sources = (*sources, heritage.SOURCE)
        clips: ClipGroup | ClipStore = ClipGroup(
            [ClipStore(store_path(stores_dir, key, "train")) for key in sources]
        )
        clip_ids = clips.ids
    else:
        clips = ClipStore(store_dir)
        clip_ids = [record["id"] for record in clips.records]
    settings = Settings(
        base=base.key,
        model_ref=model_ref or base.model_id,
        revision=None if model_ref else base.revision,
        batch_size=batch_size or base.batch_size,
        learning_rate=learning_rate or base.learning_rate,
        epochs=epochs,
        sources=sources,
        noise=noise,
        evals_per_epoch=evals_per_epoch,
        pauses=pauses,
    )
    fingerprint = settings.fingerprint(clip_ids)
    if fresh:
        clear_run(run_dir)
    record = _read_json(run_dir / RUN)
    if record and record.get("finished") and record.get("fingerprint") == fingerprint:
        print(f"The run {run_dir.name} is already finished.", flush=True)
        return {**record, "already_finished": True}

    adapter = _load(base, model_ref).to(device)
    evaluator = pause_checker = heritage_dev = None
    if stores_dir is not None:
        _check_labels(adapter, clips)
        dev = {
            key: ClipStore(store_path(stores_dir, key, "dev"))
            for key in (selection.MIXAT, selection.CASABLANCA)
        }
        dev_batch = dev_batch_size or 2 * settings.batch_size

        def evaluator(model: Adapter, outputs: Path) -> dict[str, dict[str, float]]:
            return evaluate_dev(model, dev, dev_batch, outputs, dev_max_new_tokens)

        # The pause check is made from the held out Mixat dev slice and from
        # computer made silence and noise. Its clips are close to 30 seconds
        # long, so they are transcribed in batches of the training size.
        pause_clips = pause_check.build(dev[selection.MIXAT])

        def pause_checker(model: Adapter, outputs: Path) -> pause_check.PauseScores:
            return pause_check.run(
                model, pause_clips, settings.batch_size, outputs, dev_max_new_tokens
            )

        if _has_store(stores_dir, heritage.SOURCE, "dev"):
            heritage_clips = ClipStore(store_path(stores_dir, heritage.SOURCE, "dev"))
            terms = heritage.scored_terms()

            def heritage_dev(model: Adapter, outputs: Path) -> heritage.HeritageScores:
                return heritage.run(
                    model, heritage_clips, terms, dev_batch, outputs, dev_max_new_tokens
                )

    trainer = Trainer(
        adapter,
        clips,
        clips.durations,
        clip_ids,
        settings,
        run_dir,
        workers=workers,
        evaluator=evaluator,
        pause_checker=pause_checker,
        pause_word_limit=pause_word_limit,
        heritage_dev=heritage_dev,
    )
    trainer.resume()
    run_record = {
        "run": run_dir.name,
        "base": base.key,
        "kind": base.kind,
        "fingerprint": fingerprint,
        "settings": asdict(settings),
        "casablanca_on": trainer.casablanca_on,
        "noise": noise,
        "pauses": pauses,
        "heritage_on": heritage_on,
        "pause_word_limit": pause_word_limit,
        "train_clips": len(clips),
        "train_hours": round(sum(clips.durations) / 3600, 2),
        "finished": False,
    }
    if stores_dir is not None:
        _write_json(run_dir / RUN, run_record)
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats()
    summary = trainer.run(max_steps=max_steps, checkpoint_minutes=checkpoint_minutes)
    summary.update(describe_device(device))
    summary.update(run_record)
    summary["finished"] = bool(summary["step"] >= summary["total_steps"])
    summary["parameters"] = adapter.parameter_count()
    summary["all_weights_trained"] = all(
        parameter.requires_grad for parameter in adapter.model.parameters()
    )
    summary["gpu_peak_gb"] = _peak_gb(device)
    if with_measure:
        summary["measure"] = measure(adapter, clips, settings.batch_size)
    if stores_dir is not None:
        kept = ("step", "total_steps", "steps_per_epoch", "train_seconds", "best")
        _write_json(
            run_dir / RUN,
            {**run_record, **{name: summary[name] for name in kept}}
            | {"finished": summary["finished"]},
        )
        if summary["finished"] and summary["best"]:
            # The best checkpoint is kept. The resume point and the best
            # checkpoint before it have done their job.
            best = summary["best"]
            free_folder(run_dir / CHECKPOINTS)
            for slot in BEST_SLOTS:
                if slot != best["folder"] and (run_dir / slot).exists():
                    free_folder(run_dir / slot)
            (run_dir / PREVIOUS_BEST).unlink(missing_ok=True)
            print(
                f"Run {run_dir.name} finished. Best checkpoint: step "
                f"{best['step']}, selection score {best['selection_score']:.2f}.",
                flush=True,
            )
        elif summary["finished"]:
            # Nothing passed the pause gate, so there is nothing to resume.
            if (run_dir / CHECKPOINTS).exists():
                free_folder(run_dir / CHECKPOINTS)
            print(f"Run {run_dir.name} finished. {NOTHING_KEPT}", flush=True)
    return summary


def _under_the_rule(folder: Path) -> list[dict[str, object]]:
    """The dev passes of a run, each with the numbers the rule reads today."""
    path = folder / METRICS
    lines = path.read_text(encoding="utf-8").splitlines() if path.is_file() else []
    passes = []
    for line in lines:
        if not line.strip():
            continue
        try:
            passes.append(by_the_rule(json.loads(line), folder))
        except FileNotFoundError:
            # A pass whose transcripts are gone cannot be read under the rule.
            # Only the kept checkpoint has to be, and that is checked below.
            continue
    return passes


def _gated(
    entry: Mapping[str, object],
    unchanged: Mapping[str, object] | None,
    pause_word_limit: int,
) -> dict[str, object]:
    """A dev pass with the verdicts of the two gates, worked out here."""
    verdict = pause_check.gate(
        entry.get(pause_check.CHECK),  # type: ignore[arg-type]
        (unchanged or {}).get(pause_check.CHECK),  # type: ignore[arg-type]
        pause_word_limit,
    )
    terms = heritage.gate(
        entry.get(heritage.REPORT),  # type: ignore[arg-type]
        (unchanged or {}).get(heritage.REPORT),  # type: ignore[arg-type]
    )
    return {**entry, pause_check.GATE: verdict, heritage.GATE: terms}


def _is_candidate(entry: Mapping[str, object] | None) -> bool:
    """Whether a dev pass passed the pause gate and the heritage gate."""
    return pause_check.passed(entry) and heritage.passed(entry)


def read_runs(
    runs_dir: Path, pause_word_limit: int = pause_check.WORD_LIMIT
) -> list[dict[str, object]]:
    """Every full run under `runs_dir` with its best checkpoint and base scores.

    Runs made before the rule read the joined WER kept the checkpoint that
    was best by the plain WER. `best_by_rule` names the dev pass that is best
    under the rule as it is now, so a run where the two differ is seen.

    The pause gate is applied here again, from the numbers each dev pass
    recorded, so the verdict never depends on what a run wrote about itself.
    A run made before the gate has no pause check and so no candidate. The
    heritage gate is applied here too, and only here: a run keeps its best
    step among those that pass the pause gate, and that kept step is the
    run's candidate if it also passes the heritage gate.
    """
    runs = []
    for folder in sorted(runs_dir.iterdir()) if runs_dir.is_dir() else []:
        record = _read_json(folder / RUN)
        if record is None:
            continue
        metrics = _under_the_rule(folder)
        unchanged = next((entry for entry in metrics if entry["step"] == 0), None)
        limit = (unchanged, pause_word_limit)
        best = _read_json(folder / BEST)
        if best:
            best = _gated(by_the_rule(best, folder), *limit)
        tuned = [_gated(entry, *limit) for entry in metrics if int(entry["step"]) > 0]
        if any(pause_check.CHECK in entry for entry in tuned):
            tuned = [entry for entry in tuned if _is_candidate(entry)]
        by_rule = selection.pick(tuned) if tuned else None
        runs.append(
            {
                "run": folder.name,
                "base": record["base"],
                "kind": record["kind"],
                "casablanca_on": record["casablanca_on"],
                "noise": record["noise"],
                "heritage_on": bool(record.get("heritage_on")),
                "finished": record["finished"],
                "settings": record["settings"],
                "best": {**best, "run": folder.name} if best else None,
                "best_by_rule": (
                    {name: by_rule[name] for name in ("step", "selection_score")}
                    if by_rule
                    else None
                ),
                "unchanged_base": unchanged,
            }
        )
    return runs


def _dev_cells(scores: Mapping[str, Mapping[str, float]]) -> str:
    cells = []
    for key in (selection.MIXAT, selection.CASABLANCA):
        entry = scores.get(key)
        cells.append(
            f"{entry[selection.JOINED_WER]:6.2f} {entry['wer']:6.2f} "
            f"{entry[selection.JOINED_CER]:6.2f}"
            if entry
            else " " * 20
        )
    return "   ".join(cells)


def _kept_note(entry: Mapping[str, object]) -> str:
    """Says so when the kept checkpoint is not the run's best under the rule."""
    best, by_rule = entry["best"], entry["best_by_rule"]
    if not by_rule or by_rule["step"] == best["step"]:  # type: ignore[index]
        return ""
    return (
        f"   (step {by_rule['step']} scored "  # type: ignore[index]
        f"{by_rule['selection_score']:.2f} by the rule, "  # type: ignore[index]
        "but its weights were not kept)"
    )


def _heritage_cells(entry: Mapping[str, object] | None) -> str:
    """The heritage dev report of a dev pass: joined WER and terms matched."""
    report = (entry or {}).get(heritage.REPORT)
    if not report:
        return f"{'-':>6} {'-':>7}"
    terms = f"{report[heritage.TERMS_MATCHED]}/{report[heritage.TERMS_TOTAL]}"  # type: ignore[index]
    return f"{report[selection.JOINED_WER]:6.2f} {terms:>7}"  # type: ignore[index]


def _pause_cells(entry: Mapping[str, object] | None) -> str:
    check = (entry or {}).get(pause_check.CHECK)
    if not check:
        return f"{'-':>6} {'-':>6} {'-':>5}"
    return (
        f"{check[pause_check.QUIET][selection.JOINED_WER]:6.2f} "  # type: ignore[index]
        f"{check[pause_check.LOUD][selection.JOINED_WER]:6.2f} "  # type: ignore[index]
        f"{check[pause_check.NO_SPEECH][pause_check.WORDS]:5d}"  # type: ignore[index]
    )


def _gate_cell(best: Mapping[str, object]) -> str:
    """The verdict of both gates on a kept checkpoint, with what it failed."""
    if _is_candidate(best):
        return "passed"
    if pause_check.CHECK not in best:
        return "no pause check"
    failed = list(best[pause_check.GATE]["failed"])  # type: ignore[index]
    terms = best[heritage.GATE]
    for reason in terms["failed"]:  # type: ignore[index]
        if reason == heritage.FEWER_TERMS:
            reason = (
                f"heritage terms {terms['reached']}, "  # type: ignore[index]
                f"unchanged model {terms['limit']}"  # type: ignore[index]
            )
        failed.append(reason)
    return "failed: " + ", ".join(failed)


def run_select(
    *, drive_dir: Path, pause_word_limit: int = pause_check.WORD_LIMIT
) -> dict[str, object]:
    """Apply the pause gate, the heritage gate and the selection rule.

    Only the kept checkpoint of a run that passes both gates is a
    candidate. Among the candidates the selection rule alone picks the
    winner, near tie rule included. With no candidate the table is still
    shown and no winner is named. The same holds when near candidates were
    not scored on the same heritage dev slice: the table is shown with the
    reason, and no winner is named.
    """
    runs = read_runs(drive_dir / RUNS, pause_word_limit)
    if not runs:
        raise FileNotFoundError(f"There is no run under {drive_dir / RUNS} yet.")
    candidates = [run for run in runs if run["best"] and _is_candidate(run["best"])]
    winner = None
    stopped = None
    slices: list[str] = []
    chosen = None
    try:
        if candidates:
            chosen = selection.across_runs([run["best"] for run in candidates])
    except selection.HeritageSliceError as error:
        stopped = str(error)
    if chosen is not None:
        run = next(run for run in candidates if run["run"] == chosen["run"])
        winner = {
            **chosen,
            "base": run["base"],
            "kind": run["kind"],
            "noise": run["noise"],
            "trained_on_casablanca": run["casablanca_on"],
            "trained_on_heritage": run["heritage_on"],
            heritage.REPORT: run["best"].get(heritage.REPORT),
            "folder": run["best"]["folder"],
            "settings": run["settings"],
            pause_check.CHECK: run["best"][pause_check.CHECK],
            pause_check.GATE: run["best"][pause_check.GATE],
            heritage.GATE: run["best"][heritage.GATE],
        }
        slices = list(selection.rule_slices(bool(chosen["casablanca_on"])))
    record = {
        "rule": selection.RULE,
        "near_tie_rule": selection.NEAR_TIE_RULE,
        "near_tie_margin": selection.NEAR_TIE_MARGIN,
        "metric": selection.METRIC,
        "metric_version": selection.METRIC_VERSION,
        "pause_gate": pause_check.RULE,
        "heritage_gate": heritage.GATE_RULE,
        "pause_word_limit": pause_word_limit,
        "slices": slices,
        "winner": winner,
        "stopped": stopped,
        "runs": runs,
    }
    _write_json(drive_dir / SELECTION, record)

    print("Dev scores only, from the held out dev slices.")
    print(
        'WER is the joined WER the rule reads (a standalone "and" joined to '
        "the next word). Plain is the WER of the first runs."
    )
    print(
        "Pause check: WER of quiet and of loud speech after a 20 second wait, "
        "and the words written on 12 clips with no speech. Only a checkpoint "
        "that passes the pause gate and the heritage gate is a candidate."
    )
    print(
        "Heritage dev: WER and distinctive heritage terms written correctly "
        "on held out synthetic sentences. Heritage gate: a checkpoint must "
        "write at least as many of those terms correctly as the unchanged "
        "model. Among the candidates the rule reads the terms for a near tie "
        f"only: candidates within {selection.NEAR_TIE_MARGIN} points of the "
        "best selection score. A run trained on heritage clips has "
        "heritage-on in its name.\n"
    )
    if pause_word_limit != pause_check.WORD_LIMIT:
        print(
            f"DRY RUN: the word limit of the pause gate is {pause_word_limit}, "
            f"not the {pause_check.WORD_LIMIT} of the rule.\n"
        )
    columns = f"{'WER':>6} {'plain':>6} {'CER':>6}"
    pause_columns = f"{'quiet':>6} {'loud':>6} {'words':>5}"
    heritage_columns = f"{'WER':>6} {'terms':>7}"
    # The first column is as wide as the longest run name, so the numbers of
    # a run with a long name still stand under their headings.
    wide = max([44, *(len(str(entry["run"])) for entry in runs)])
    slices_heading = f"{'Mixat dev':<20}   {'Casablanca dev':<20}"
    print(
        f"{'':{wide}} {'':>5}   {slices_heading}   {'Heritage dev':<14}   Pause check"
    )
    print(
        f"{'run':{wide}} {'step':>5}   {columns}   {columns}   "
        f"{heritage_columns}   {pause_columns}   gates"
    )
    # Each base unchanged, from a run that measured its pauses if there is one.
    unchanged: dict[str, Mapping[str, object]] = {}
    for entry in runs:
        base = entry["unchanged_base"]
        key = str(entry["base"])
        if base and (key not in unchanged or pause_check.CHECK not in unchanged[key]):
            unchanged[key] = base
    for key, base in unchanged.items():
        name = f"{key} (unchanged)"
        print(
            f"{name:{wide}} {0:>5}   {_dev_cells(base['dev_scores'])}   "
            f"{_heritage_cells(base)}   {_pause_cells(base)}"
        )
    for entry in runs:
        best = entry["best"]
        if best is None:
            reason = (
                "no checkpoint passed the pause gate"
                if entry["finished"]
                else "no scored checkpoint yet"
            )
            print(f"{entry['run']:{wide}} {reason}")
            continue
        note = "" if entry["finished"] else "   (run not finished)"
        note += _kept_note(entry)
        print(
            f"{entry['run']:{wide}} {best['step']:>5}   "
            f"{_dev_cells(best['dev_scores'])}   {_heritage_cells(best)}   "
            f"{_pause_cells(best)}   {_gate_cell(best)}{note}"
        )
    if stopped:
        print(f"\nNo winner: {stopped}")
        return record
    if winner is None:
        print(f"\n{NO_WINNER}")
        return record
    print(
        f"\nWinner by the rule: {winner['run']} at step {winner['step']}, "
        f"selection score {winner['selection_score']:.2f} "
        f"(average joined dev WER over {' and '.join(slices)}; "
        f"plain {winner['plain_score']:.2f})."
    )
    found = winner[selection.NEAR_TIE]
    print(f"Near tie rule: {found['reason']}")  # type: ignore[index]
    if len(found["group"]) > 1:  # type: ignore[index]
        for near in found["group"]:  # type: ignore[index]
            terms = (
                "no heritage dev numbers, counted as none right"
                if near[selection.TERMS_MATCHED] is None
                else f"{near[selection.TERMS_MATCHED]} of "
                f"{near[selection.TERMS_TOTAL]} distinctive heritage terms"
            )
            print(
                f"  {near['run']} at step {near['step']}: selection score "
                f"{near['selection_score']:.2f}, {terms}"
            )
    return record


def _model_card(winner: Mapping[str, object], base: BaseSpec) -> str:
    scores = winner["dev_scores"]
    lines = [
        "---",
        "license: other",
        f"base_model: {base.model_id}",
        "language: ar",
        "---",
        "",
        "# Rawi Emirati speech model",
        "",
        "Private. Not for publication or redistribution.",
        "",
        f"A full fine-tune of {base.model_id} at revision {base.revision}, "
        "for a non-commercial hackathon entry.",
        "",
        "Training data: the Mixat train split (CC BY-NC-SA 4.0)"
        + (
            " and the Casablanca Emirati validation split (CC BY-NC-ND 4.0)."
            if winner["trained_on_casablanca"]
            else "."
        ),
        (
            "It was also trained on the synthetic heritage training clips of "
            "this project: sentences written for it and voiced by text to "
            "speech, not checked by a native speaker."
            if winner.get("trained_on_heritage")
            else "It was not trained on the synthetic heritage clips of this project."
        ),
        "Nothing else was trained on. The checkpoint was chosen by the "
        "selection rule of this project on the held out dev slices of Mixat "
        "and Casablanca. Between candidates within "
        f"{selection.NEAR_TIE_MARGIN} points of the best score, the rule "
        "reads the distinctive heritage terms on the heritage dev slice.",
        str(winner[selection.NEAR_TIE]["reason"]),  # type: ignore[index]
        "It passed the pause gate and the heritage gate: on the heritage dev "
        f"slice it wrote {winner[heritage.GATE]['reached']} distinctive "  # type: ignore[index]
        f"heritage terms correctly, the unchanged model "
        f"{winner[heritage.GATE]['limit']}.",  # type: ignore[index]
        "",
        f"Run: {winner['run']}, step {winner['step']}.",
        "",
        "Dev scores (held out dev slices):",
        "",
    ]
    for key, entry in scores.items():
        lines.append(
            f"- {SOURCES[key].label}: WER {entry[selection.JOINED_WER]} "
            f"(plain {entry['wer']}), CER {entry[selection.JOINED_CER]}"
        )
    report = winner.get(heritage.REPORT)
    if report:
        lines.append(
            f"- Heritage dev slice (synthetic): WER "
            f"{report[selection.JOINED_WER]}, "  # type: ignore[index]
            f"{report[heritage.TERMS_MATCHED]} of "  # type: ignore[index]
            f"{report[heritage.TERMS_TOTAL]} distinctive terms"  # type: ignore[index]
        )
    lines += ["", selection.METRIC]
    return "\n".join(lines) + "\n"


def run_push_winner(
    *,
    drive_dir: Path,
    stores_dir: Path,
    work_dir: Path,
    hub_dir: Path | None = None,
    dev_batch_size: int = 16,
    dev_max_new_tokens: int = MAX_NEW_TOKENS,
    export_tolerance: float = EXPORT_TOLERANCE,
    pause_word_limit: int = pause_check.WORD_LIMIT,
) -> dict[str, object]:
    """Push the checkpoint the selection rule chose to the winner repo.

    The rule is applied again here, from the dev scores on Drive, so what is
    pushed is always its current outcome. The exported half precision files
    are scored on the dev slices once more before they are uploaded.

    The word limit of the pause gate can be opened for a dry run only, which
    pushes to a local folder. A push to the real repo always uses the limit
    of the rule.
    """
    if pause_word_limit != pause_check.WORD_LIMIT and hub_dir is None:
        raise SystemExit(REAL_PUSH_LIMIT)
    chosen = run_select(drive_dir=drive_dir, pause_word_limit=pause_word_limit)
    winner = chosen["winner"]
    if winner is None:
        raise SystemExit("Nothing was pushed: there is no winner to push.")
    base = BASES[str(winner["base"])]
    hub = winner_hub(hub_dir)
    check_winner_token(hub)

    source = drive_dir / RUNS / str(winner["run"]) / str(winner["folder"])
    export = work_dir / "export" / "winner"
    if export.exists():
        free_folder(export)
    adapter = load_adapter(base.kind, source)
    adapter.save(export)
    del adapter
    to_serving_precision(export, SERVING_DTYPES[base.kind])
    (export / "README.md").write_text(_model_card(winner, base), encoding="utf-8")

    print("Scoring the exported files on the dev slices", flush=True)
    reloaded = load_adapter(base.kind, export).to(pick_device())
    dev = {
        key: ClipStore(store_path(stores_dir, key, "dev"))
        for key in (selection.MIXAT, selection.CASABLANCA)
    }
    exported_scores = evaluate_dev(
        reloaded, dev, dev_batch_size, max_new_tokens=dev_max_new_tokens
    )
    del reloaded
    on = bool(winner["casablanca_on"])
    exported_score = selection.selection_score(exported_scores, on)
    gap = abs(exported_score - float(winner["selection_score"]))
    if gap > export_tolerance:
        raise RuntimeError(
            f"The exported files score {exported_score:.2f} on the dev slices and "
            f"the chosen checkpoint scored {winner['selection_score']:.2f}. "
            "Nothing was pushed."
        )

    started = time.monotonic()
    message = f"{winner['run']} at step {winner['step']}"
    pushed = push_winner(hub, export, chosen, message)
    record = {
        "repo": pushed["repo"],
        "revision": pushed["revision"],
        "kind": base.kind,
        "base": base.key,
        "base_model": base.model_id,
        "base_revision": base.revision,
        "run": winner["run"],
        "step": winner["step"],
        "selection_score": winner["selection_score"],
        "trained_on_heritage": bool(winner.get("trained_on_heritage")),
        selection.NEAR_TIE: winner[selection.NEAR_TIE],
        heritage.GATE: winner.get(heritage.GATE),
        "dev_scores": winner["dev_scores"],
        "exported_dev_scores": exported_scores,
        "files": pushed["files"],
        "push_seconds": round(time.monotonic() - started, 1),
    }
    _write_json(drive_dir / WINNER, record)
    print(f"\n{WINNER_START}")
    print(f"repo: {record['repo']}")
    print(f"revision: {record['revision']}")
    print(f"kind: {record['kind']}")
    print(f"run: {record['run']} at step {record['step']}")
    trained = "yes" if record["trained_on_heritage"] else "no"
    print(f"trained on synthetic heritage clips: {trained}")
    for key, entry in exported_scores.items():
        print(
            f"dev {key}: WER {entry[selection.JOINED_WER]} "
            f"(plain {entry['wer']}) CER {entry[selection.JOINED_CER]}"
        )
    print(WINNER_END)
    print(
        "\nFor the final scoring, in ml/notebooks/score.ipynb:\n"
        f"  --checkpoint-repo {record['repo']} "
        f"--checkpoint-revision {record['revision']} "
        f"--checkpoint-kind {record['kind']}"
    )
    return record


def run_push_scratch(
    *,
    base_key: str,
    run_dir: Path,
    work_dir: Path,
    name: str,
    store_dir: Path | None = None,
    stores_dir: Path | None = None,
    best: bool = False,
    model_ref: str | None = None,
    hub_dir: Path | None = None,
) -> dict[str, object]:
    """Push a run to the scratch repo: its newest checkpoint, or its best one.

    The pushed files are then loaded again and used to transcribe one clip,
    which proves that what is on the Hub is a working model.
    """
    base = BASES[base_key]
    if best:
        record = _read_json(run_dir / BEST)
        finished = (_read_json(run_dir / RUN) or {}).get("finished")
        if record is None and finished:
            # Every step of the run failed the pause gate. That is a result
            # of the run, not an error, and the next run must still start.
            print(f"Nothing to push for {run_dir.name}. {NOTHING_KEPT}", flush=True)
            return {"pushed": False, "base": base.key, "reason": NOTHING_KEPT}
        if record is None:
            raise FileNotFoundError(f"The run in {run_dir} has no best checkpoint.")
        adapter = load_adapter(base.kind, run_dir / str(record["folder"]))
        step = record["step"]
    else:
        checkpoint = latest_checkpoint(run_dir / CHECKPOINTS)
        if checkpoint is None:
            raise FileNotFoundError(f"There is no checkpoint in {run_dir}.")
        adapter = _load(base, model_ref)
        step = load_checkpoint(checkpoint, adapter.model)["step"]
    export = work_dir / "export" / name
    if export.exists():
        free_folder(export)
    adapter.save(export)
    del adapter
    to_serving_precision(export, SERVING_DTYPES[base.kind])

    device = pick_device()
    reloaded = load_adapter(base.kind, export).to(device)
    reloaded.model.eval()
    if stores_dir is not None:
        store_dir = store_path(stores_dir, selection.MIXAT, "dev")
    clip = ClipStore(store_dir)[0]
    transcript = reloaded.transcribe([clip.audio], max_new_tokens=32)[0]
    del reloaded

    started = time.monotonic()
    message = f"{name}: {base.label} at step {step}"
    pushed = push_to_scratch(scratch_hub(hub_dir), export, name, message)
    pushed.update(
        base=base.key,
        step=step,
        bytes=sum(path.stat().st_size for path in export.rglob("*") if path.is_file()),
        push_seconds=round(time.monotonic() - started, 1),
        reload_transcript_characters=len(transcript),
    )
    free_folder(export)
    return pushed


def write_result(path: Path | None, result: dict[str, object]) -> None:
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(result, indent=2, ensure_ascii=False), "utf-8")
