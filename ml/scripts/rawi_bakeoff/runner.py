"""The bake-off loop: for each model, transcribe what is missing, then score.

Safe to stop and start again at any point. Clips that already have a saved
transcript are never sent to a model twice.

Saved transcripts are reused only for the exact model that made them. Each
run folder records its model and revision, and a model is refused, not
skipped, when the folder it would use holds another model's transcripts.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from rawi_bakeoff.audio import decode_audio, duration_seconds
from rawi_bakeoff.config import (
    DATASETS,
    MODELS,
    PUBLIC_TEST_SETS,
    DatasetSpec,
    ModelSpec,
)
from rawi_bakeoff.data import Clip, clip_ids, load_clips
from rawi_bakeoff.report import collect_scores, write_results_md
from rawi_bakeoff.scoring import is_done, score_run, transcripts_fingerprint
from rawi_bakeoff.store import ResultStore, RunMismatchError
from rawi_bakeoff.transcribers import (
    MissingSecretError,
    Output,
    Transcriber,
    _describe,
    build_transcriber,
)
from rawi_eval import CURRENT_METRIC_VERSION, ORIGINAL_METRIC_VERSION, GlossaryTerm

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
REFUSED = "refused, the folder holds another model's transcripts"


class FinalScoringError(ValueError):
    """A fine-tuned model may not be scored on a public test split this way."""


class ModelNotWorkingError(RuntimeError):
    """A model failed too many clips in a row to be worth continuing."""


@dataclass(frozen=True)
class Outcome:
    model: str
    dataset: str
    status: str
    detail: str = ""
    model_label: str = ""
    dataset_label: str = ""

    @property
    def ok(self) -> bool:
        return self.status in (SCORED, ALREADY_DONE)


def run_identity(dataset: DatasetSpec, model: ModelSpec) -> dict:
    """What a run folder records about the model its transcripts came from."""
    return {
        "dataset": dataset.key,
        "model": model.key,
        "model_label": model.label,
        "kind": model.kind,
        "model_id": model.model_id,
        "revision": model.revision,
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }


def _same_transcripts(saved: dict, records: Sequence[dict]) -> bool:
    """Whether a saved score was made from these transcripts.

    A score file names the fingerprint of its transcripts, so a changed
    reference or output is seen even when the number of clips is the same.
    The score files of the first bake-off were saved before fingerprints
    existed. They are matched by their clip counts, as they always were:
    scoring them again with today's glossary would change published numbers.
    """
    failed = sum(1 for record in records if record.get("error"))
    if saved.get("clips") != len(records) or saved.get("clips_failed") != failed:
        return False
    fingerprint = saved.get("transcripts_sha256")
    return fingerprint is None or fingerprint == transcripts_fingerprint(records)


def rescore(
    store: ResultStore,
    dataset: DatasetSpec,
    model: ModelSpec,
    terms: Sequence[GlossaryTerm],
    version: int,
) -> dict | None:
    """Score every saved transcript of one run and save the scores.

    Raises RunMismatchError when the transcripts came from another model or
    revision. Scores of the original metric version are kept as first saved
    for as long as the transcripts behind them are the same, so the published
    bake-off numbers do not drift when the glossary changes.
    """
    saved_records = store.load_records(dataset.key, model.key)
    store.check_identity(
        dataset.key, model.key, model.model_id, model.revision, saved_records.values()
    )
    records = list(saved_records.values())
    if not records:
        return None
    if version == ORIGINAL_METRIC_VERSION:
        saved = store.load_scores(dataset.key, model.key, version)
        if saved is not None and _same_transcripts(saved, records):
            return saved
    expected = dataset.expected_clips
    partial = expected is not None and len(records) < expected
    scores = score_run(
        dataset,
        model,
        records,
        terms,
        requested_clips=len(records) if partial else None,
        expected_clips=expected,
        version=version,
    )
    store.save_scores(dataset.key, model.key, scores, version)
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
        "revision": model.revision,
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


def _outcome(
    model: ModelSpec, dataset: DatasetSpec, status: str, detail: str = ""
) -> Outcome:
    return Outcome(
        model.key,
        dataset.key,
        status,
        detail,
        model_label=model.label,
        dataset_label=dataset.label,
    )


def is_bakeoff_model(model: ModelSpec) -> bool:
    """True for the general models of the bake-off, exactly as configured."""
    return MODELS.get(model.key) == model


def check_final_scoring(
    store: ResultStore,
    dataset_keys: Sequence[str],
    models: Sequence[ModelSpec],
    *,
    final_test_scoring: bool,
) -> None:
    """Guard the one final scoring of a fine-tuned model on the public test splits.

    The Mixat and Casablanca Emirati test splits may never help to choose a
    model. The general models of the bake-off are scored on them freely. A
    fine-tuned model is scored on them once: for the frozen winner, when the
    final test scoring is asked for by name, and never for a second
    checkpoint. Raises FinalScoringError before anything is loaded or saved.
    """
    tuned = [model for model in models if not is_bakeoff_model(model)]
    if final_test_scoring and not tuned:
        raise FinalScoringError(
            "the final test scoring is for a fine-tuned checkpoint, and none was "
            "named. Nothing was run."
        )
    guarded = [key for key in dataset_keys if key in PUBLIC_TEST_SETS]
    if not tuned or not guarded:
        return
    sets = " and ".join(DATASETS[key].label for key in guarded)
    if not final_test_scoring:
        raise FinalScoringError(
            f"{tuned[0].label} is a fine-tuned model, and {sets} may not be "
            "scored for it in an ordinary run. Nothing was run. These test "
            "splits are scored once, for the frozen winner, in the final test "
            "scoring section of ml/notebooks/score.ipynb (the switch "
            "--final-test-scoring), after Parth confirms the winner is frozen."
        )
    if len(tuned) > 1:
        raise FinalScoringError(
            "the final test scoring is for one frozen checkpoint, and "
            f"{len(tuned)} fine-tuned models were named. Nothing was run."
        )
    earlier = sorted(
        {
            model_key
            for dataset_key, model_key in store.runs()
            if dataset_key in PUBLIC_TEST_SETS
            and model_key not in MODELS
            and model_key != tuned[0].key
        }
    )
    if earlier:
        raise FinalScoringError(
            "the final test scoring was already done for another fine-tuned "
            f"model: {', '.join(earlier)}. It happens once, so nothing was run "
            f"for {tuned[0].label}."
        )


def run_bakeoff(
    store: ResultStore,
    dataset_keys: Sequence[str],
    models: Sequence[str | ModelSpec],
    terms: Sequence[GlossaryTerm],
    *,
    limit: int | None = None,
    version: int = CURRENT_METRIC_VERSION,
    final_test_scoring: bool = False,
    build: Callable[[ModelSpec], Transcriber] = build_transcriber,
    loader: Callable[[DatasetSpec, int | None], Iterable[Clip]] = load_clips,
    log: Callable[[str], None] = print,
) -> list[Outcome]:
    """Score each model on each test set, skipping whatever is already saved.

    `models` holds keys of the bake-off models, or whole specs for models
    that are not in the config, such as a fine-tuned checkpoint. Scores are
    saved under the given metric version.

    A fine-tuned model is refused on the public test splits unless
    `final_test_scoring` is set. See `check_final_scoring`.
    """
    specs = [MODELS[entry] if isinstance(entry, str) else entry for entry in models]
    check_final_scoring(
        store, dataset_keys, specs, final_test_scoring=final_test_scoring
    )
    outcomes: list[Outcome] = []
    for model in specs:
        model_key = model.key
        log(f"\n== {model.label} ==")
        transcriber: Transcriber | None = None
        blocked: Outcome | None = None

        try:
            for dataset_key in dataset_keys:
                dataset = DATASETS[dataset_key]
                if blocked is not None:
                    outcomes.append(
                        _outcome(model, dataset, blocked.status, blocked.detail)
                    )
                    continue
                records = store.load_records(dataset_key, model_key)
                try:
                    store.check_identity(
                        dataset_key,
                        model_key,
                        model.model_id,
                        model.revision,
                        records.values(),
                    )
                except RunMismatchError as error:
                    # Never fall back to the saved transcripts: they belong
                    # to another model, and scoring them here would publish
                    # that model's numbers under this one's name.
                    log(f"  REFUSED on {dataset.label}: {error}")
                    outcomes.append(_outcome(model, dataset, REFUSED, str(error)))
                    continue
                if store.load_identity(dataset_key, model_key) is None:
                    store.save_identity(
                        dataset_key, model_key, run_identity(dataset, model)
                    )
                done = {clip for clip, record in records.items() if is_done(record)}
                wanted = clip_ids(dataset, limit)
                if wanted is not None and done.issuperset(wanted):
                    rescore(store, dataset, model, terms, version)
                    log(f"  {dataset.label}: already transcribed, skipping")
                    outcomes.append(_outcome(model, dataset, ALREADY_DONE))
                    continue

                if transcriber is None:
                    log("  loading the model (the first time, this downloads it)")
                    try:
                        transcriber = build(model)
                    except MissingSecretError as error:
                        log(f"  SKIPPED: {error}. Add it in the Colab secrets panel.")
                        blocked = _outcome(model, dataset, NO_KEY, str(error))
                    except Exception as error:
                        log(f"  FAILED to load: {_describe(error)}")
                        blocked = _outcome(model, dataset, FAILED, _describe(error))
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
                    rescore(store, dataset, model, terms, version)
                    blocked = _outcome(model, dataset, FAILED, str(error))
                    outcomes.append(blocked)
                    continue
                except Exception as error:
                    # Everything transcribed so far is already saved.
                    log(f"  FAILED on {dataset.label}: {_describe(error)}")
                    rescore(store, dataset, model, terms, version)
                    outcomes.append(_outcome(model, dataset, FAILED, _describe(error)))
                    continue
                scores = rescore(store, dataset, model, terms, version)
                write_results_md(store, collect_scores(store, version=version), version)
                detail = f"{ran} clips run"
                if failed:
                    detail += f", {failed} failed and will be retried on the next run"
                if scores is not None:
                    rate = scores["wer"]["rate"]
                    shown = "n/a" if rate is None else f"{rate * 100:.1f} %"
                    detail += f", WER {shown} over {scores['clips']} clips"
                log(f"  {dataset.label}: saved. {detail}")
                status = FAILED if failed else SCORED
                outcomes.append(_outcome(model, dataset, status, detail))
        finally:
            if transcriber is not None:
                transcriber.close()
    write_results_md(store, collect_scores(store, version=version), version)
    return outcomes


def _label(labels: Mapping[str, object], key: str, given: str) -> str:
    if given:
        return given
    return labels[key].label if key in labels else key


def summarise(outcomes: Sequence[Outcome]) -> str:
    lines = ["", "Summary"]
    for outcome in outcomes:
        model = _label(MODELS, outcome.model, outcome.model_label)
        dataset = _label(DATASETS, outcome.dataset, outcome.dataset_label)
        tail = f" ({outcome.detail})" if outcome.detail else ""
        lines.append(f"  {model} on {dataset}: {outcome.status}{tail}")
    return "\n".join(lines)
