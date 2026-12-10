"""The bake-off loop: for each model, transcribe what is missing, then score.

Safe to stop and start again at any point. Clips that already have a saved
transcript are never sent to a model twice.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from rawi_bakeoff.audio import decode_audio, duration_seconds
from rawi_bakeoff.config import DATASETS, MODELS, DatasetSpec, ModelSpec
from rawi_bakeoff.data import Clip, clip_ids, load_clips
from rawi_bakeoff.report import collect_scores, write_results_md
from rawi_bakeoff.scoring import is_done, score_run
from rawi_bakeoff.store import ResultStore
from rawi_bakeoff.transcribers import (
    MissingSecretError,
    Output,
    Transcriber,
    _describe,
    build_transcriber,
)
from rawi_eval import GlossaryTerm

PROGRESS_EVERY = 50
# A model that fails this many clips in a row is not going to recover by
# itself: the key is wrong, the request is malformed, the quota ran out or the
# model cannot load its inputs. It is stopped, so it does not burn hours of
# GPU time.
EARLY_STOP_CLIPS = 8

SCORED = "scored"
ALREADY_DONE = "already done"
NO_KEY = "skipped, key missing"
FAILED = "failed"


class ModelNotWorkingError(RuntimeError):
    """A model failed too many clips in a row to be worth continuing."""


@dataclass(frozen=True)
class Outcome:
    model: str
    dataset: str
    status: str
    detail: str = ""

    @property
    def ok(self) -> bool:
        return self.status in (SCORED, ALREADY_DONE)


def rescore(
    store: ResultStore,
    dataset: DatasetSpec,
    model: ModelSpec,
    terms: Sequence[GlossaryTerm],
) -> dict | None:
    """Score every saved transcript of one run and save the scores."""
    records = list(store.load_records(dataset.key, model.key).values())
    if not records:
        return None
    expected = dataset.expected_clips
    partial = expected is not None and len(records) < expected
    scores = score_run(
        dataset,
        model,
        records,
        terms,
        requested_clips=len(records) if partial else None,
        expected_clips=expected,
    )
    store.save_scores(dataset.key, model.key, scores)
    return scores


def _record(
    clip: Clip, model: ModelSpec, output: Output, duration: float | None, seconds: float
) -> dict:
    record = {
        "clip_id": clip.clip_id,
        "index": clip.index,
        "source_id": clip.source_id,
        "reference": clip.reference,
        "extra_references": dict(clip.extra_references),
        "hypothesis": output.text,
        "duration_s": None if duration is None else round(duration, 3),
        "seconds": round(seconds, 3),
        "model_id": model.model_id,
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    if output.error:
        record["error"] = output.error
    return record


def _transcribe_batch(
    store: ResultStore,
    dataset: DatasetSpec,
    model: ModelSpec,
    transcriber: Transcriber,
    batch: Sequence[Clip],
) -> tuple[int, dict[str, Output]]:
    """Transcribe one batch and save it.

    Returns how many clips failed, and the output of each clip that reached
    the model, in order. A clip whose audio could not be read never reaches
    the model.
    """
    decoded = []
    outputs: dict[str, Output] = {}
    from_model: dict[str, Output] = {}
    durations: dict[str, float] = {}
    for clip in batch:
        try:
            samples = decode_audio(clip.audio)
        except Exception as error:
            outputs[clip.clip_id] = Output(
                error="could not read audio: " + _describe(error)
            )
            continue
        durations[clip.clip_id] = duration_seconds(samples)
        decoded.append((clip, samples))

    started = time.monotonic()
    if decoded:
        results = transcriber.transcribe([samples for _, samples in decoded])
        if len(results) != len(decoded):
            raise RuntimeError(
                f"{model.key} returned {len(results)} transcripts "
                f"for {len(decoded)} clips"
            )
        for (clip, _), output in zip(decoded, results, strict=True):
            outputs[clip.clip_id] = from_model[clip.clip_id] = output
    seconds = (time.monotonic() - started) / max(len(decoded), 1)

    store.append_records(
        dataset.key,
        model.key,
        [
            _record(
                clip, model, outputs[clip.clip_id], durations.get(clip.clip_id), seconds
            )
            for clip in batch
        ],
    )
    failed = sum(1 for clip in batch if outputs[clip.clip_id].error)
    return failed, from_model


def _transcribe_pending(
    store: ResultStore,
    dataset: DatasetSpec,
    model: ModelSpec,
    transcriber: Transcriber,
    clips: Iterable[Clip],
    done: set[str],
    tried: set[str],
    log: Callable[[str], None],
) -> tuple[int, int]:
    """Run every clip that is not done yet. Returns (clips run, clips failed).

    `done` holds the clips with a saved transcript and `tried` every clip
    with a saved record, failed ones included.

    Raises ModelNotWorkingError when EARLY_STOP_CLIPS clips in a row fail in
    the model. Once the model has saved transcripts, a clip that already
    failed on an earlier run does not count towards that: it is a problem
    with the clip, and must not keep the run from reaching the clips after it.
    """
    ran = failed = streak = 0
    last_error = ""
    batch: list[Clip] = []

    def flush() -> None:
        nonlocal ran, failed, streak, last_error, batch
        if not batch:
            return
        failed_now, from_model = _transcribe_batch(
            store, dataset, model, transcriber, batch
        )
        failed += failed_now
        before = ran
        ran += len(batch)
        batch = []
        for clip_id, output in from_model.items():
            if not output.error:
                streak = 0
            elif not done or clip_id not in tried:
                streak += 1
                last_error = output.error
        if streak >= EARLY_STOP_CLIPS:
            raise ModelNotWorkingError(
                f"stopped early, {streak} clips in a row failed. "
                f"Last error: {last_error}"
            )
        if ran // PROGRESS_EVERY != before // PROGRESS_EVERY:
            log(f"    {ran} clips transcribed and saved")

    for clip in clips:
        if clip.clip_id in done:
            continue
        batch.append(clip)
        if len(batch) >= transcriber.batch_size:
            flush()
    flush()
    return ran, failed


def run_bakeoff(
    store: ResultStore,
    dataset_keys: Sequence[str],
    model_keys: Sequence[str],
    terms: Sequence[GlossaryTerm],
    *,
    limit: int | None = None,
    build: Callable[[ModelSpec], Transcriber] = build_transcriber,
    loader: Callable[[DatasetSpec, int | None], Iterable[Clip]] = load_clips,
    log: Callable[[str], None] = print,
) -> list[Outcome]:
    """Score each model on each test set, skipping whatever is already saved."""
    outcomes: list[Outcome] = []
    for model_key in model_keys:
        model = MODELS[model_key]
        log(f"\n== {model.label} ==")
        transcriber: Transcriber | None = None
        blocked: Outcome | None = None
        try:
            for dataset_key in dataset_keys:
                dataset = DATASETS[dataset_key]
                if blocked is not None:
                    outcomes.append(
                        Outcome(model_key, dataset_key, blocked.status, blocked.detail)
                    )
                    continue
                records = store.load_records(dataset_key, model_key)
                done = {clip for clip, record in records.items() if is_done(record)}
                wanted = clip_ids(dataset, limit)
                if wanted is not None and done.issuperset(wanted):
                    rescore(store, dataset, model, terms)
                    log(f"  {dataset.label}: already transcribed, skipping")
                    outcomes.append(Outcome(model_key, dataset_key, ALREADY_DONE))
                    continue

                if transcriber is None:
                    log("  loading the model (the first time, this downloads it)")
                    try:
                        transcriber = build(model)
                    except MissingSecretError as error:
                        log(f"  SKIPPED: {error}. Add it in the Colab secrets panel.")
                        blocked = Outcome(model_key, dataset_key, NO_KEY, str(error))
                    except Exception as error:
                        log(f"  FAILED to load: {_describe(error)}")
                        blocked = Outcome(
                            model_key, dataset_key, FAILED, _describe(error)
                        )
                    if blocked is not None:
                        outcomes.append(blocked)
                        continue

                log(f"  {dataset.label}: {len(done)} clips saved, running the rest")
                try:
                    ran, failed = _transcribe_pending(
                        store,
                        dataset,
                        model,
                        transcriber,
                        loader(dataset, limit),
                        done,
                        set(records),
                        log,
                    )
                except ModelNotWorkingError as error:
                    log(f"  FAILED on {dataset.label}: {error}")
                    rescore(store, dataset, model, terms)
                    blocked = Outcome(model_key, dataset_key, FAILED, str(error))
                    outcomes.append(blocked)
                    continue
                except Exception as error:
                    # Everything transcribed so far is already saved.
                    log(f"  FAILED on {dataset.label}: {_describe(error)}")
                    rescore(store, dataset, model, terms)
                    outcomes.append(
                        Outcome(model_key, dataset_key, FAILED, _describe(error))
                    )
                    continue
                scores = rescore(store, dataset, model, terms)
                write_results_md(store, collect_scores(store))
                detail = f"{ran} clips run"
                if failed:
                    detail += f", {failed} failed and will be retried on the next run"
                if scores is not None:
                    rate = scores["wer"]["rate"]
                    shown = "n/a" if rate is None else f"{rate * 100:.1f} %"
                    detail += f", WER {shown} over {scores['clips']} clips"
                log(f"  {dataset.label}: saved. {detail}")
                status = FAILED if failed else SCORED
                outcomes.append(Outcome(model_key, dataset_key, status, detail))
        finally:
            if transcriber is not None:
                transcriber.close()
    write_results_md(store, collect_scores(store))
    return outcomes


def summarise(outcomes: Sequence[Outcome]) -> str:
    lines = ["", "Summary"]
    for outcome in outcomes:
        model = MODELS[outcome.model].label
        dataset = DATASETS[outcome.dataset].label
        tail = f" ({outcome.detail})" if outcome.detail else ""
        lines.append(f"  {model} on {dataset}: {outcome.status}{tail}")
    return "\n".join(lines)
