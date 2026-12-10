import json

import pytest
from conftest import CountingTranscriber

from rawi_bakeoff.config import DATASETS, MODELS
from rawi_bakeoff.data import Clip, load_clips, sample_fake_outputs
from rawi_bakeoff.report import collect_scores
from rawi_bakeoff.runner import (
    ALREADY_DONE,
    EARLY_STOP_CLIPS,
    FAILED,
    NO_KEY,
    SCORED,
    run_bakeoff,
)
from rawi_bakeoff.store import ResultStore
from rawi_bakeoff.transcribers import MissingSecretError, Output, Transcriber


def _quiet(_message: str) -> None:
    pass


class Builder:
    """Hands out counting fake models and remembers each one it built."""

    def __init__(self, **options) -> None:
        self.options = options
        self.built: list[CountingTranscriber] = []

    def __call__(self, spec):
        transcriber = CountingTranscriber(spec, **self.options)
        self.built.append(transcriber)
        return transcriber


def test_a_full_run_saves_transcripts_scores_and_the_table(store: ResultStore, terms):
    build = Builder()
    outcomes = run_bakeoff(store, ["sample"], ["fake"], terms, build=build, log=_quiet)
    assert [(o.status, o.ok) for o in outcomes] == [(SCORED, True)]
    assert build.built[0].clips_seen == 6
    assert build.built[0].closed is True

    records = store.load_records("sample", "fake")
    assert len(records) == 6
    first = records["sample-00000"]
    assert first["reference"] == "من وين يايب هالناقة"
    assert first["hypothesis"] == "من وين جايب هالناقة"
    assert first["duration_s"] == 0.5
    assert first["model_id"] == "fake"
    assert "error" not in first

    scores = store.load_scores("sample", "fake")
    assert scores["complete"] is True
    assert scores["requested_clips"] is None
    assert scores["wer"]["rate"] == pytest.approx(5 / 30)
    table = (store.root / "benchmark_results.md").read_text(encoding="utf-8")
    assert "| Fake model (dry run) | Built-in sample (dry run) | 16.7 |" in table


def test_a_rerun_skips_a_model_that_is_already_scored(store: ResultStore, terms):
    run_bakeoff(store, ["sample"], ["fake"], terms, build=Builder(), log=_quiet)
    build = Builder()
    outcomes = run_bakeoff(store, ["sample"], ["fake"], terms, build=build, log=_quiet)
    assert [o.status for o in outcomes] == [ALREADY_DONE]
    # The model was never even loaded.
    assert build.built == []


def test_a_run_cut_short_carries_on_from_the_missing_clips(store: ResultStore, terms):
    # Pretend Colab disconnected after two clips of an earlier run.
    run_bakeoff(
        store, ["sample"], ["fake"], terms, limit=2, build=Builder(), log=_quiet
    )
    partial = store.load_scores("sample", "fake")
    assert (partial["clips"], partial["requested_clips"]) == (2, 2)
    assert partial["complete"] is False
    lines_before = store.transcripts_path("sample", "fake").read_text().splitlines()

    build = Builder()
    outcomes = run_bakeoff(store, ["sample"], ["fake"], terms, build=build, log=_quiet)
    assert [o.status for o in outcomes] == [SCORED]
    # Only the four clips that were missing went to the model.
    assert build.built[0].clips_seen == 4
    lines_after = store.transcripts_path("sample", "fake").read_text().splitlines()
    assert lines_after[:2] == lines_before
    assert len(lines_after) == 6
    assert store.load_scores("sample", "fake")["complete"] is True


def test_the_first_look_clips_are_not_paid_for_twice(store: ResultStore, terms):
    run_bakeoff(
        store, ["sample"], ["fake"], terms, limit=5, build=Builder(), log=_quiet
    )
    build = Builder()
    outcomes = run_bakeoff(
        store, ["sample"], ["fake"], terms, limit=5, build=build, log=_quiet
    )
    assert [o.status for o in outcomes] == [ALREADY_DONE]
    assert build.built == []


def test_a_failed_clip_is_saved_as_failed_and_retried_next_time(
    store: ResultStore, terms
):
    lengths = list(sample_fake_outputs())
    build = Builder(fail_lengths=[lengths[2]])
    outcomes = run_bakeoff(store, ["sample"], ["fake"], terms, build=build, log=_quiet)
    assert [(o.status, o.ok) for o in outcomes] == [(FAILED, False)]
    assert "1 failed" in outcomes[0].detail
    records = store.load_records("sample", "fake")
    assert "the model choked" in records["sample-00002"]["error"]
    # The rest of its batch was saved by retrying the clips one at a time.
    assert sum(1 for record in records.values() if "error" not in record) == 5
    scores = store.load_scores("sample", "fake")
    assert (scores["clips_failed"], scores["complete"]) == (1, False)

    retry = Builder()
    outcomes = run_bakeoff(store, ["sample"], ["fake"], terms, build=retry, log=_quiet)
    assert [o.status for o in outcomes] == [SCORED]
    assert retry.built[0].clips_seen == 1
    assert store.load_scores("sample", "fake")["complete"] is True


def test_a_clip_with_unreadable_audio_fails_alone(store: ResultStore, terms):
    def loader(spec, limit):
        clips = list(load_clips(spec, limit))
        broken = Clip(
            clip_id=clips[0].clip_id,
            index=0,
            audio=b"not audio",
            reference=clips[0].reference,
        )
        return [broken, *clips[1:]]

    outcomes = run_bakeoff(
        store, ["sample"], ["fake"], terms, build=Builder(), loader=loader, log=_quiet
    )
    assert outcomes[0].status == FAILED
    records = store.load_records("sample", "fake")
    assert records["sample-00000"]["error"].startswith("could not read audio")
    assert records["sample-00001"]["hypothesis"]


def test_a_missing_key_skips_that_model_and_runs_the_next(store: ResultStore, terms):
    def build(spec):
        if spec.key == "openai-gpt-transcribe":
            raise MissingSecretError("OPENAI_API_KEY is not set")
        return CountingTranscriber(spec)

    messages: list[str] = []
    outcomes = run_bakeoff(
        store,
        ["sample"],
        ["openai-gpt-transcribe", "fake"],
        terms,
        build=build,
        log=messages.append,
    )
    assert [(o.model, o.status) for o in outcomes] == [
        ("openai-gpt-transcribe", NO_KEY),
        ("fake", SCORED),
    ]
    assert any("SKIPPED: OPENAI_API_KEY is not set" in message for message in messages)
    assert store.load_records("sample", "openai-gpt-transcribe") == {}


def test_a_model_that_fails_to_load_does_not_stop_the_others(store: ResultStore, terms):
    def build(spec):
        if spec.key == "whisper-large-v3":
            raise OSError("gated repo, access not granted")
        return CountingTranscriber(spec)

    outcomes = run_bakeoff(
        store, ["sample"], ["whisper-large-v3", "fake"], terms, build=build, log=_quiet
    )
    assert [(o.model, o.status) for o in outcomes] == [
        ("whisper-large-v3", FAILED),
        ("fake", SCORED),
    ]
    assert "gated repo" in outcomes[0].detail


def test_a_crash_in_the_middle_keeps_what_was_already_saved(store: ResultStore, terms):
    def loader(spec, limit):
        for clip in load_clips(spec, limit):
            if clip.index == 4:
                raise ConnectionError("the download dropped")
            yield clip

    outcomes = run_bakeoff(
        store, ["sample"], ["fake"], terms, build=Builder(), loader=loader, log=_quiet
    )
    assert outcomes[0].status == FAILED
    assert "the download dropped" in outcomes[0].detail
    # The first full batch of four was written before the crash.
    assert len(store.load_records("sample", "fake")) == 4
    assert store.load_scores("sample", "fake")["clips"] == 4


class Broken(Transcriber):
    """A model whose every clip fails, like an API call with a wrong key."""

    def __init__(self, spec) -> None:
        super().__init__(spec)
        self.clips_seen = 0

    def transcribe(self, audio):
        self.clips_seen += len(audio)
        return [Output(error="AuthenticationError: bad key") for _ in audio]


def _many_clips(spec, limit):
    """Thirty clips for any test set, built from the six sample clips."""
    sample = list(load_clips(DATASETS["sample"], None))
    for index in range(30):
        source = sample[index % len(sample)]
        yield Clip(
            clip_id=f"{spec.key}-{index:05d}",
            index=index,
            audio=source.audio,
            reference=source.reference,
        )


def test_a_model_whose_first_clips_all_fail_is_stopped_early(store: ResultStore, terms):
    broken: list[Broken] = []

    def build(spec):
        if spec.key == "fake":
            return CountingTranscriber(spec)
        broken.append(Broken(spec))
        return broken[-1]

    messages: list[str] = []
    outcomes = run_bakeoff(
        store,
        ["sample", "casablanca_uae_test"],
        ["openai-gpt-transcribe", "fake"],
        terms,
        build=build,
        loader=_many_clips,
        log=messages.append,
    )
    # It gave up after the first clips instead of grinding through all thirty,
    # and did not touch the second test set at all.
    assert broken[0].clips_seen == EARLY_STOP_CLIPS
    assert len(store.load_records("sample", "openai-gpt-transcribe")) == 8
    assert store.load_records("casablanca_uae_test", "openai-gpt-transcribe") == {}
    openai = [o for o in outcomes if o.model == "openai-gpt-transcribe"]
    assert [o.status for o in openai] == [FAILED, FAILED]
    assert "8 clips in a row failed" in openai[0].detail
    assert "AuthenticationError: bad key" in openai[0].detail
    assert any("stopped early" in message for message in messages)

    # The next model still ran, and the broken one is not in the results table.
    assert [o.status for o in outcomes if o.model == "fake"] == [SCORED, SCORED]
    in_table = {
        scores["model"] for scores in collect_scores(store, include_partial=True)
    }
    assert in_table == {"fake"}
    table = (store.root / "benchmark_results.md").read_text(encoding="utf-8")
    assert "OpenAI" not in table


def test_a_few_failed_clips_among_good_ones_do_not_stop_a_model(
    store: ResultStore, terms
):
    lengths = list(sample_fake_outputs())
    build = Builder(fail_lengths=[lengths[0]])
    outcomes = run_bakeoff(
        store, ["sample"], ["fake"], terms, build=build, loader=_many_clips, log=_quiet
    )
    # One clip in six fails all the way through, and the run still finishes.
    assert "stopped early" not in outcomes[0].detail
    records = store.load_records("sample", "fake")
    assert len(records) == 30
    assert sum(1 for record in records.values() if record.get("error")) == 5


def test_clips_that_failed_before_do_not_stop_a_model_that_works(
    store: ResultStore, terms
):
    # Ten of the thirty clips fail every time, as broken clips would.
    lengths = list(sample_fake_outputs())
    options = {"fail_lengths": lengths[:2]}
    datasets = ["sample", "casablanca_uae_test"]
    run_bakeoff(
        store,
        datasets,
        ["fake"],
        terms,
        build=Builder(**options),
        loader=_many_clips,
        log=_quiet,
    )
    assert len(store.load_records("sample", "fake")) == 30

    # On the next run only those ten are left, so ten clips fail in a row.
    # The model has transcripts saved, so that is not a reason to stop it.
    build = Builder(**options)
    outcomes = run_bakeoff(
        store, datasets, ["fake"], terms, build=build, loader=_many_clips, log=_quiet
    )
    assert [o.status for o in outcomes] == [FAILED, FAILED]
    assert all("10 failed" in o.detail for o in outcomes)
    assert not any("stopped early" in o.detail for o in outcomes)
    # Both test sets were worked through: ten retries each.
    retried = [record for record in store.load_records("sample", "fake").values()]
    assert sum(1 for record in retried if record.get("error")) == 10
    assert len(store.load_records("casablanca_uae_test", "fake")) == 30


def test_a_model_that_stops_working_part_way_is_stopped(store: ResultStore, terms):
    class RunsDry(Transcriber):
        """Works for ten clips, then fails every clip, like a spent quota."""

        def __init__(self, spec) -> None:
            super().__init__(spec)
            self.clips_seen = 0

        def transcribe(self, audio):
            outputs = []
            for _ in audio:
                self.clips_seen += 1
                if self.clips_seen <= 10:
                    outputs.append(Output(text="هلا"))
                else:
                    outputs.append(Output(error="RateLimitError: quota used up"))
            return outputs

    built: list[RunsDry] = []

    def build(spec):
        built.append(RunsDry(spec))
        return built[-1]

    outcomes = run_bakeoff(
        store, ["sample"], ["fake"], terms, build=build, loader=_many_clips, log=_quiet
    )
    assert outcomes[0].status == FAILED
    assert "clips in a row failed" in outcomes[0].detail
    assert "quota used up" in outcomes[0].detail
    # It stopped a few clips after the quota ran out, far short of thirty.
    assert built[0].clips_seen == 20
    records = store.load_records("sample", "fake")
    assert sum(1 for record in records.values() if not record.get("error")) == 10


def test_scores_pick_up_a_glossary_that_arrives_later(store: ResultStore, terms):
    run_bakeoff(store, ["sample"], ["fake"], [], build=Builder(), log=_quiet)
    assert store.load_scores("sample", "fake")["heritage"]["accuracy"] is None
    # No model runs this time, yet the heritage score fills in.
    build = Builder()
    run_bakeoff(store, ["sample"], ["fake"], terms, build=build, log=_quiet)
    assert build.built == []
    assert store.load_scores("sample", "fake")["heritage"]["total"] == 3


def test_every_real_test_set_and_model_has_what_the_runner_needs():
    for spec in DATASETS.values():
        assert spec.expected_clips and spec.text_column
    for spec in MODELS.values():
        assert spec.batch_size >= 1
        assert not spec.secret_required or spec.secret
    json.dumps([spec.label for spec in MODELS.values()])
