"""The one final scoring of a fine-tuned model on the public test splits.

The Mixat and Casablanca Emirati test splits may never help to choose a
model. The general models of the bake-off are scored on them freely. A
fine-tuned checkpoint is refused on them in an ordinary run, and scored on
them once when the final test scoring is asked for by name.
"""

import pytest
from conftest import CountingTranscriber

from rawi_bakeoff.cli import main
from rawi_bakeoff.config import (
    DATASETS,
    MODELS,
    PUBLIC_TEST_SETS,
    ModelSpec,
    checkpoint_spec,
)
from rawi_bakeoff.data import Clip, load_clips
from rawi_bakeoff.runner import (
    SCORED,
    FinalScoringError,
    check_final_scoring,
    is_bakeoff_model,
    run_bakeoff,
)
from rawi_bakeoff.store import ResultStore

REVISION = "0123456789abcdef0123456789abcdef01234567"
NEXT_REVISION = "89abcdef0123456789abcdef0123456789abcdef"
TUNED = checkpoint_spec("parthbtw/rawi-asr", REVISION, "cohere_asr_v2", "Rawi")
LATER = checkpoint_spec("parthbtw/rawi-asr", NEXT_REVISION, "cohere_asr_v2", "Rawi")
TEST_SETS = list(PUBLIC_TEST_SETS)


def _quiet(_message: str) -> None:
    pass


class Builder:
    """Hands out counting fake models and remembers each one it built."""

    def __init__(self) -> None:
        self.built: list[CountingTranscriber] = []

    def __call__(self, spec):
        transcriber = CountingTranscriber(spec)
        self.built.append(transcriber)
        return transcriber


def _six_clips(spec, limit):
    """Six clips for any test set, built from the sample clips. No download."""
    for clip in load_clips(DATASETS["sample"], None):
        yield Clip(
            clip_id=f"{spec.key}-{clip.index:05d}",
            index=clip.index,
            audio=clip.audio,
            reference=clip.reference,
        )


def _run(store, datasets, models, terms, build, **options):
    return run_bakeoff(
        store,
        datasets,
        models,
        terms,
        build=build,
        loader=_six_clips,
        log=_quiet,
        **options,
    )


def test_the_public_test_sets_are_the_two_named_in_the_rules():
    assert PUBLIC_TEST_SETS == ("mixat_test", "casablanca_uae_test")


def test_only_the_configured_bakeoff_models_count_as_general_models():
    assert all(is_bakeoff_model(model) for model in MODELS.values())
    assert not is_bakeoff_model(TUNED)
    # Fine-tuned weights given the key of a baseline are not a baseline.
    baseline = MODELS["cohere-transcribe-2"]
    disguised = ModelSpec(
        key=baseline.key,
        label=baseline.label,
        kind=baseline.kind,
        model_id="parthbtw/rawi-asr",
        revision=REVISION,
    )
    assert not is_bakeoff_model(disguised)


@pytest.mark.parametrize(
    "datasets", [["mixat_test"], TEST_SETS, ["sample", *TEST_SETS]]
)
def test_a_fine_tuned_model_is_refused_on_a_public_test_set_in_an_ordinary_run(
    store: ResultStore, terms, datasets
):
    build = Builder()
    with pytest.raises(FinalScoringError, match="may not be scored") as refused:
        _run(store, datasets, [TUNED], terms, build)

    assert "Rawi (revision 0123456789ab) is a fine-tuned model" in str(refused.value)
    assert "--final-test-scoring" in str(refused.value)
    # Nothing was loaded and nothing was saved, not even for the sample.
    assert build.built == []
    assert not store.root.exists()


def test_a_baseline_next_to_a_fine_tuned_model_is_not_run_either(
    store: ResultStore, terms
):
    build = Builder()
    with pytest.raises(FinalScoringError):
        _run(store, TEST_SETS, ["fake", TUNED], terms, build)
    assert build.built == []
    assert not store.root.exists()


def test_the_final_test_scoring_scores_the_frozen_model_on_the_test_sets(
    store: ResultStore, terms
):
    build = Builder()
    outcomes = _run(store, TEST_SETS, [TUNED], terms, build, final_test_scoring=True)

    assert [outcome.status for outcome in outcomes] == [SCORED, SCORED]
    assert build.built[0].clips_seen == 12
    for key in TEST_SETS:
        assert len(store.load_records(key, TUNED.key)) == 6
        identity = store.load_identity(key, TUNED.key)
        assert (identity["model_id"], identity["revision"]) == (
            "parthbtw/rawi-asr",
            REVISION,
        )


def test_the_final_test_scoring_can_be_finished_after_a_disconnect(
    store: ResultStore, terms
):
    _run(store, ["mixat_test"], [TUNED], terms, Builder(), final_test_scoring=True)
    # The same checkpoint carries on with the second test set.
    build = Builder()
    outcomes = _run(store, TEST_SETS, [TUNED], terms, build, final_test_scoring=True)
    assert [outcome.ok for outcome in outcomes] == [True, True]
    assert build.built[0].clips_seen == 6


def test_the_final_test_scoring_happens_for_one_checkpoint_only(
    store: ResultStore, terms
):
    _run(store, TEST_SETS, [TUNED], terms, Builder(), final_test_scoring=True)

    build = Builder()
    with pytest.raises(FinalScoringError, match="already done") as refused:
        _run(store, TEST_SETS, [LATER], terms, build, final_test_scoring=True)

    assert TUNED.key in str(refused.value)
    assert build.built == []
    assert not store.run_dir("mixat_test", LATER.key).exists()
    # Two checkpoints in one final scoring are refused as well.
    with pytest.raises(FinalScoringError, match="one frozen checkpoint"):
        check_final_scoring(
            ResultStore(store.root.parent / "empty"),
            TEST_SETS,
            [TUNED, LATER],
            final_test_scoring=True,
        )


def test_the_switch_without_a_fine_tuned_model_is_refused(store: ResultStore, terms):
    build = Builder()
    with pytest.raises(FinalScoringError, match="none was named"):
        _run(store, TEST_SETS, ["fake"], terms, build, final_test_scoring=True)
    assert build.built == []


def test_bakeoff_models_are_scored_on_the_test_sets_as_before(
    store: ResultStore, terms
):
    outcomes = _run(store, TEST_SETS, ["fake"], terms, Builder())
    assert [outcome.status for outcome in outcomes] == [SCORED, SCORED]
    # A saved baseline does not count as an earlier final scoring.
    check_final_scoring(store, TEST_SETS, [TUNED], final_test_scoring=True)


@pytest.mark.parametrize("datasets", [["sample"], ["heritage_test"]])
def test_a_fine_tuned_model_needs_no_switch_away_from_the_public_test_sets(
    store: ResultStore, datasets
):
    check_final_scoring(store, datasets, [TUNED], final_test_scoring=False)
    check_final_scoring(store, datasets, [TUNED, LATER], final_test_scoring=False)


# The command line.

CHECKPOINT = ["--checkpoint-repo", "parthbtw/rawi-asr"]
CHECKPOINT += ["--checkpoint-revision", REVISION, "--checkpoint-kind", "fake"]


@pytest.mark.parametrize(
    "datasets",
    [
        ["--datasets", "mixat_test,casablanca_uae_test"],
        ["--datasets", "all"],
        # No test set named means all, which is the two public test sets.
        [],
    ],
)
def test_the_run_command_refuses_a_checkpoint_on_the_public_test_sets(
    tmp_path, capsys, datasets
):
    results = tmp_path / "results"
    code = main(["run", "--results-dir", str(results), *datasets, *CHECKPOINT])
    output = capsys.readouterr().out
    assert code == 2
    assert "Error:" in output
    assert "is a fine-tuned model" in output
    assert "Mixat test and Casablanca Emirati test may not be scored" in output
    assert "final test scoring section of ml/notebooks/score.ipynb" in output
    assert not results.exists()


def test_the_run_command_passes_the_final_test_scoring_switch_on(
    tmp_path, capsys, monkeypatch
):
    seen = {}

    def fake_run(store, dataset_keys, models, terms, **options):
        seen.update(options, datasets=list(dataset_keys), models=list(models))
        return []

    monkeypatch.setattr("rawi_bakeoff.cli.run_bakeoff", fake_run)
    results = ["--results-dir", str(tmp_path / "results")]
    assert main(["run", *results, *CHECKPOINT, "--final-test-scoring"]) == 0
    assert seen["final_test_scoring"] is True
    assert seen["datasets"] == TEST_SETS
    assert [model.key for model in seen["models"]] == [
        "ft--parthbtw--rawi-asr--0123456789ab--dry-run"
    ]

    # Without the switch the runner is told so, and it is the one that refuses.
    assert main(["run", *results, *CHECKPOINT]) == 0
    assert seen["final_test_scoring"] is False


def test_the_switch_is_refused_on_the_command_line_without_a_checkpoint(
    tmp_path, capsys
):
    results = tmp_path / "results"
    arguments = ["--models", "fake", "--datasets", "sample", "--final-test-scoring"]
    assert main(["run", "--results-dir", str(results), *arguments]) == 2
    assert "none was named" in capsys.readouterr().out
    assert not results.exists()
