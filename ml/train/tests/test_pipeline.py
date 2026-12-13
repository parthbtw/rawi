"""The whole pipeline on tiny models and made up clips, start to finish.

Prepare the stores, train both bases with dev scoring (one run is cut off
and resumed), apply the selection rule and push the winner. The Hub is a
local folder. Nothing here reads a dataset.
"""

from __future__ import annotations

import json
import shutil

import pytest

from rawi_train import heritage, hub, pause_check, selection, stages
from rawi_train.adapters import load_adapter
from rawi_train.checkpoint import latest_checkpoint
from rawi_train.cli import run_name
from rawi_train.config import BASES, SCRATCH_REPO, WINNER_REPO
from rawi_train.data import ClipStore
from rawi_train.prepare import store_path

COHERE, WHISPER = "cohere-transcribe-2", "whisper-large-v3"
# Tiny random models write noise where nobody speaks, so the word limit of
# the pause gate is left wide open here, as in every dry run.
OPEN = 1_000_000


class Pipeline:
    def __init__(self, root, tiny_models):
        self.stores = root / "stores"
        self.drive = root / "drive"
        self.work = root / "work"
        self.hub = root / "hub"
        self.tiny = tiny_models
        self.results = {}

    def run_dir(self, base, casablanca=True, noise=False):
        on, loud = ("on" if casablanca else "off"), ("on" if noise else "off")
        return self.drive / stages.RUNS / run_name(base, on, loud, 2)

    def train(self, base, casablanca=True, noise=False, **options):
        return stages.run_train(
            base_key=base,
            stores_dir=self.stores,
            run_dir=self.run_dir(base, casablanca, noise),
            casablanca=casablanca,
            noise=noise,
            model_ref=str(self.tiny[base]),
            epochs=2,
            batch_size=4,
            learning_rate=1e-3,
            dev_max_new_tokens=8,
            **{"pause_word_limit": OPEN, **options},
        )


@pytest.fixture(scope="module")
def pipeline(tiny_models, tmp_path_factory):
    made = Pipeline(tmp_path_factory.mktemp("pipeline"), tiny_models)
    made.results["prepare"] = stages.run_prepare(stores_dir=made.stores, sample=True)
    made.results["cut_off"] = made.train(COHERE, max_steps=4)
    made.checkpoint_after_cut = latest_checkpoint(
        made.run_dir(COHERE) / stages.CHECKPOINTS
    )
    made.results["cohere"] = made.train(COHERE)
    made.results["whisper"] = made.train(WHISPER, noise=True)
    made.results["whisper_off"] = made.train(WHISPER, casablanca=False)
    made.results["select"] = stages.run_select(
        drive_dir=made.drive, pause_word_limit=OPEN
    )
    made.results["winner"] = stages.run_push_winner(
        drive_dir=made.drive,
        stores_dir=made.stores,
        work_dir=made.work,
        hub_dir=made.hub,
        dev_max_new_tokens=8,
        export_tolerance=1000.0,
        pause_word_limit=OPEN,
    )
    return made


def test_the_stores_hold_out_dev_clips_and_flagged_clips(pipeline):
    report = pipeline.results["prepare"]
    assert report["mixat_train"]["train"] == 16
    assert report["mixat_train"]["dev"] == 6
    assert report["mixat_train"]["extra_speech"] == 2
    assert report["casablanca_uae_validation"]["train"] == 8
    assert report["casablanca_uae_validation"]["dev"] == 4


def test_a_run_cut_off_by_a_disconnect_carries_on_from_its_checkpoint(pipeline):
    cut_off, whole = pipeline.results["cut_off"], pipeline.results["cohere"]
    assert cut_off["step"] == 4 and cut_off["finished"] is False
    assert pipeline.checkpoint_after_cut.name == "step-0000004"
    assert whole["resumed_from"] == 4
    assert whole["step"] == whole["total_steps"] == 12
    assert whole["finished"] is True
    # Dev scoring: before training, twice per epoch and at the end. The
    # resumed process did not score steps 0 and 3 a second time.
    assert [entry["step"] for entry in whole["metrics"]] == [0, 3, 6, 9, 12]
    # The best checkpoint stays. The resume point is given back to Drive.
    run_dir = pipeline.run_dir(COHERE)
    assert not (run_dir / stages.CHECKPOINTS).exists()
    assert (run_dir / whole["best"]["folder"] / hub.WEIGHTS).is_file()


def test_the_casablanca_switch_sets_what_is_trained_on_and_what_decides(pipeline):
    on, off = pipeline.results["whisper"], pipeline.results["whisper_off"]
    assert on["train_clips"] == 24 and off["train_clips"] == 16
    assert on["casablanca_on"] is True and off["casablanca_on"] is False
    assert off["settings"]["sources"] == ("mixat_train",)
    best = off["best"]
    assert best["selection_score"] == pytest.approx(
        best["dev_scores"]["mixat_train"]["wer"]
    )
    # Both dev slices are scored in every run, whatever the switch says.
    for result in (on, off):
        for entry in result["metrics"]:
            assert set(entry["dev_scores"]) == {
                "mixat_train",
                "casablanca_uae_validation",
            }
            assert entry["dev_scores"]["mixat_train"]["clips"] == 6
            assert entry["dev_scores"]["casablanca_uae_validation"]["clips"] == 4


def test_dev_clips_never_reach_a_training_batch(pipeline):
    dev_ids = set()
    for key in ("mixat_train", "casablanca_uae_validation", "heritage_train"):
        dev = ClipStore(store_path(pipeline.stores, key, "dev"))
        train = ClipStore(store_path(pipeline.stores, key, "train"))
        dev_ids |= {record["id"] for record in dev.records}
        assert not dev_ids & {record["id"] for record in train.records}
    outputs = pipeline.run_dir(WHISPER, noise=True) / stages.DEV_OUTPUTS
    scored, paused = set(), set()
    for path in outputs.rglob("*.jsonl"):
        ids = {
            json.loads(line)["id"]
            for line in path.read_text(encoding="utf-8").splitlines()
        }
        if path.name.startswith("pause_"):
            paused |= ids
        else:
            scored |= ids
    assert scored == dev_ids
    # The pause check is made from the Mixat dev slice and from computer made
    # silence and noise, and from nothing else.
    mixat_dev = {name for name in dev_ids if name.startswith("mixat_train")}
    for name in paused:
        group, _, clip = name.partition(":")
        assert group in pause_check.GROUPS
        assert clip in mixat_dev or group == pause_check.NO_SPEECH
    assert len({name for name in paused if name.startswith("no_speech:")}) == 12


def test_the_noise_switch_is_recorded_with_the_run(pipeline):
    assert pipeline.results["whisper"]["noise"] is True
    assert pipeline.results["cohere"]["noise"] is False
    record = json.loads(
        (pipeline.run_dir(WHISPER, noise=True) / stages.RUN).read_text()
    )
    assert record["settings"]["noise"] is True and record["finished"] is True


def test_a_finished_run_is_not_trained_again(pipeline, monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("A finished run must not load its model again.")

    monkeypatch.setattr(stages, "_load", refuse)
    again = pipeline.train(COHERE)
    assert again["already_finished"] is True
    assert again["best"] == pipeline.results["cohere"]["best"]


def test_the_winner_is_the_lowest_average_dev_wer_over_all_runs(pipeline):
    chosen = pipeline.results["select"]
    bests = {}
    for folder in (pipeline.drive / stages.RUNS).iterdir():
        best = json.loads((folder / "best.json").read_text())
        scores = best["dev_scores"]
        average = (
            scores["mixat_train"]["joined_wer"]
            + scores["casablanca_uae_validation"]["joined_wer"]
        ) / 2
        bests[folder.name] = (average, best["tie_break_cer"], best["step"])
    assert len(bests) == 3
    lowest = min(average for average, _, _ in bests.values())
    winner = chosen["winner"]
    assert bests[winner["run"]][0] == pytest.approx(lowest)
    assert winner["selection_score"] == pytest.approx(lowest)
    assert winner["step"] >= 1
    assert chosen["rule"] == selection.RULE
    assert chosen["slices"] == ["mixat_train", "casablanca_uae_validation"]
    saved = json.loads((pipeline.drive / stages.SELECTION).read_text())
    assert saved["winner"]["run"] == winner["run"]
    # Each base's unchanged score is shown for comparison and is no candidate.
    assert all(run["unchanged_base"]["step"] == 0 for run in chosen["runs"])


def test_the_winner_is_pushed_whole_to_the_root_of_the_winner_repo(pipeline):
    record = pipeline.results["winner"]
    chosen = pipeline.results["select"]["winner"]
    repo = pipeline.hub / WINNER_REPO

    assert record["repo"] == WINNER_REPO
    assert len(record["revision"]) == 40
    assert record["run"] == chosen["run"] and record["step"] == chosen["step"]
    commits = (repo / "commits.jsonl").read_text().splitlines()
    assert [json.loads(line)["revision"] for line in commits] == [record["revision"]]
    assert json.loads(commits[0])["path"] == ""
    assert json.loads((pipeline.drive / stages.WINNER).read_text()) == record
    # The record says the winner passed the heritage gate, and by how much.
    assert record["heritage_gate"] == chosen["heritage_gate"]
    assert record["heritage_gate"]["passed"] is True

    base = BASES[record["base"]]
    config = json.loads((repo / "config.json").read_text())
    assert (
        config["dtype"]
        == {"cohere_asr_v2": "bfloat16", "whisper": "float16"}[base.kind]
    )
    # What is in the repo is the best checkpoint of the winning run, and it
    # loads the way the speech service and the final scoring load it.
    served = load_adapter(base.kind, repo)
    kept = load_adapter(
        base.kind, pipeline.drive / stages.RUNS / chosen["run"] / chosen["folder"]
    )
    for (name, pushed), (_, best) in zip(
        served.model.named_parameters(), kept.model.named_parameters(), strict=True
    ):
        assert (pushed - best).abs().max() < 1e-2, name
    card = (repo / "README.md").read_text()
    assert "Private" in card and base.model_id in card
    # The card carries dev scores only.
    assert "test" not in card.lower()
    assert "Dev scores" in card
    assert not (pipeline.hub / SCRATCH_REPO).exists()


def test_an_export_that_scores_differently_is_not_pushed(pipeline, monkeypatch):
    def worse(adapter, dev, batch_size, outputs_dir=None, max_new_tokens=0):
        far = {"wer": 999.0, "cer": 999.0, "joined_wer": 999.0, "joined_cer": 999.0}
        return {key: dict(far) for key in dev}

    monkeypatch.setattr(stages, "evaluate_dev", worse)
    log = pipeline.hub / WINNER_REPO / "commits.jsonl"
    before = log.read_text()
    with pytest.raises(RuntimeError, match="Nothing was pushed"):
        stages.run_push_winner(
            drive_dir=pipeline.drive,
            stores_dir=pipeline.stores,
            work_dir=pipeline.work,
            hub_dir=pipeline.hub,
            dev_max_new_tokens=8,
            pause_word_limit=OPEN,
        )
    assert log.read_text() == before


def test_the_best_checkpoint_of_a_trial_run_goes_to_the_scratch_repo(pipeline):
    run_dir = pipeline.run_dir(WHISPER, casablanca=False)
    pushed = stages.run_push_scratch(
        base_key=WHISPER,
        stores_dir=pipeline.stores,
        run_dir=run_dir,
        work_dir=pipeline.work,
        name=f"runs/{run_dir.name}",
        best=True,
        hub_dir=pipeline.hub,
    )
    assert pushed["repo"] == SCRATCH_REPO
    assert pushed["step"] == pipeline.results["whisper_off"]["best"]["step"]
    landed = pipeline.hub / SCRATCH_REPO / "runs" / run_dir.name
    assert (landed / hub.WEIGHTS).is_file()
    commits = (pipeline.hub / WINNER_REPO / "commits.jsonl").read_text().splitlines()
    assert len(commits) == 1


def test_fresh_removes_what_the_run_wrote_and_nothing_else(pipeline, tmp_path):
    run_dir = tmp_path / "run"
    (run_dir / "checkpoints" / "step-0000001").mkdir(parents=True)
    (run_dir / "best-a").mkdir()
    (run_dir / "best.json").write_text("{}")
    (run_dir / "metrics.jsonl").write_text("{}")
    (run_dir / "my-notes.txt").write_text("keep me")
    stages.clear_run(run_dir)
    assert [path.name for path in run_dir.iterdir()] == ["my-notes.txt"]


def test_a_transcript_too_long_for_the_model_stops_the_run_before_training(
    pipeline, monkeypatch
):
    from rawi_train.adapters import WhisperAdapter

    monkeypatch.setattr(WhisperAdapter, "too_long", lambda self, texts: [0, 5])
    with pytest.raises(ValueError, match="2 training transcripts"):
        stages.run_train(
            base_key=WHISPER,
            stores_dir=pipeline.stores,
            run_dir=pipeline.drive / "elsewhere",
            model_ref=str(pipeline.tiny[WHISPER]),
            batch_size=4,
        )
    assert not (pipeline.drive / "elsewhere" / stages.RUN).exists()


def test_whisper_counts_label_tokens_against_its_limit(tiny_models):
    adapter = load_adapter("whisper", tiny_models[WHISPER])
    limit = int(adapter.model.config.max_target_positions)
    word = "\N{ARABIC LETTER MEEM}\N{ARABIC LETTER REH} "
    assert adapter.too_long(["short", word * (limit * 2), word]) == [1]


def test_every_dev_pass_of_a_full_run_holds_a_pause_check(pipeline):
    for result in (pipeline.results["cohere"], pipeline.results["whisper"]):
        assert result["pauses"] is False and result["pause_word_limit"] == OPEN
        passes = result["metrics"]
        for entry in passes:
            check = entry[pause_check.CHECK]
            assert set(check) == set(pause_check.GROUPS)
            assert check[pause_check.NO_SPEECH]["clips"] == 12
            # The made up dev clips are too short to be speech clips of the check.
            assert check[pause_check.QUIET]["clips"] == 0
        # The unchanged model is measured and is never given a verdict.
        assert pause_check.GATE not in passes[0]
        for entry in passes[1:]:
            assert entry[pause_check.GATE]["limits"][pause_check.NO_SPEECH] == OPEN
        assert pause_check.passed(result["best"])
    chosen = pipeline.results["select"]
    assert pause_check.passed(chosen["winner"])
    assert chosen["pause_word_limit"] == OPEN


def _other_drive(pipeline, drive, name):
    # Outside the drive of the fixture, so its selection is not disturbed.
    return pipeline.work / drive / stages.RUNS / name


def test_a_run_with_pauses_trains_and_records_the_switch(
    pipeline, base_key, monkeypatch
):
    # The made up clips are about a second long, so the check is told to take
    # short clips, and its waits are cut to keep the test quick.
    monkeypatch.setattr(pause_check, "MIN_SECONDS", 0.5)
    monkeypatch.setattr(pause_check, "MIN_WORDS", 1)
    monkeypatch.setattr(pause_check, "WAIT_SECONDS", 1.0)
    monkeypatch.setattr(pause_check, "NO_SPEECH_SECONDS", 2.0)
    name = run_name(base_key, "on", "off", 1, None, "on")
    run_dir = _other_drive(pipeline, "paused-drive", name)
    assert run_dir.name.endswith("--epochs-1--pauses-on")
    summary = stages.run_train(
        base_key=base_key,
        stores_dir=pipeline.stores,
        run_dir=run_dir,
        pauses=True,
        model_ref=str(pipeline.tiny[base_key]),
        epochs=1,
        batch_size=4,
        learning_rate=1e-3,
        dev_max_new_tokens=8,
        pause_word_limit=OPEN,
    )
    assert summary["finished"] is True and summary["pauses"] is True
    record = json.loads((run_dir / stages.RUN).read_text(encoding="utf-8"))
    assert record["pauses"] is True and record["settings"]["pauses"] is True
    assert all(loss == loss for loss in summary["losses"])
    passes = summary["metrics"]
    assert [entry["step"] for entry in passes] == [0, 3, 6]
    for entry in passes:
        check = entry[pause_check.CHECK]
        assert check[pause_check.QUIET]["clips"] == 6
        assert check[pause_check.LOUD]["clips"] == 6
    # Whatever a tiny random model does, what is kept follows the verdicts.
    passing = [entry for entry in passes[1:] if pause_check.passed(entry)]
    if passing:
        assert summary["best"]["step"] == selection.pick(passing)["step"]
    else:
        assert summary["best"] is None
    outputs = run_dir / stages.DEV_OUTPUTS / "step-0000003"
    assert (outputs / "pause_quiet_after_wait.jsonl").is_file()


def test_a_run_in_which_no_step_passes_keeps_nothing_and_is_still_finished(
    pipeline, monkeypatch, capsys
):
    calls = []

    def never_quiet(adapter, clips, batch_size, outputs_dir=None, max_new_tokens=0):
        calls.append(outputs_dir.name)
        quiet = 0.0 if len(calls) == 1 else 50.0
        return {
            pause_check.QUIET: {"joined_wer": quiet, "clips": 40},
            pause_check.LOUD: {"joined_wer": 0.0, "clips": 40},
            pause_check.NO_SPEECH: {"words": 0, "clips": 12},
        }

    monkeypatch.setattr(pause_check, "run", never_quiet)
    run_dir = _other_drive(pipeline, "gated-drive", "never-quiet")
    options = {
        "base_key": WHISPER,
        "stores_dir": pipeline.stores,
        "run_dir": run_dir,
        "model_ref": str(pipeline.tiny[WHISPER]),
        "epochs": 1,
        "batch_size": 4,
        "dev_max_new_tokens": 8,
    }
    # The run is cut off once, so it leaves a resume point on the drive.
    cut_off = stages.run_train(**options, max_steps=2)
    assert cut_off["finished"] is False
    assert latest_checkpoint(run_dir / stages.CHECKPOINTS).name == "step-0000002"
    summary = stages.run_train(**options)
    assert summary["resumed_from"] == 2
    assert calls == ["step-0000000", "step-0000003", "step-0000006"]
    assert summary["finished"] is True and summary["best"] is None
    for entry in summary["metrics"][1:]:
        assert entry[pause_check.GATE]["failed"] == [pause_check.QUIET]
        assert entry[pause_check.GATE]["limits"][pause_check.NO_SPEECH] == 3
    # No weights are left behind: no best checkpoint and no resume point.
    left = {path.name for path in run_dir.iterdir()}
    assert not left & {*stages.BEST_SLOTS, stages.BEST, stages.CHECKPOINTS}
    assert f"Run never-quiet finished. {stages.NOTHING_KEPT}" in capsys.readouterr().out

    # Started again it is known as finished, and its push has nothing to do.
    assert stages.run_train(**options)["already_finished"] is True
    pushed = stages.run_push_scratch(
        base_key=WHISPER,
        stores_dir=pipeline.stores,
        run_dir=run_dir,
        work_dir=pipeline.work,
        name="runs/never-quiet",
        best=True,
        hub_dir=pipeline.work / "other-hub",
    )
    assert pushed["pushed"] is False
    assert not (pipeline.work / "other-hub").exists()
    chosen = stages.run_select(drive_dir=run_dir.parents[1])
    assert chosen["winner"] is None


def test_every_run_reports_the_heritage_dev_slice_and_none_trains_on_it_unasked(
    pipeline,
):
    report = pipeline.results["prepare"]["heritage_train"]
    assert report["train"] == 12 and report["dev"] == 6 and report["sample"] is True
    dev = ClipStore(store_path(pipeline.stores, heritage.SOURCE, "dev"))
    dev_ids = [record["id"] for record in dev.records]
    for name in ("cohere", "whisper", "whisper_off"):
        result = pipeline.results[name]
        assert result["heritage_on"] is False
        assert heritage.SOURCE not in result["settings"]["sources"]
        for entry in result["metrics"]:
            scores = entry[heritage.REPORT]
            assert scores["clips"] == 6
            assert scores["terms_total"] >= 6
            assert 0 <= scores["terms_matched"] <= scores["terms_total"]
    outputs = pipeline.run_dir(COHERE) / stages.DEV_OUTPUTS / "step-0000006"
    lines = (outputs / "heritage_dev.jsonl").read_text(encoding="utf-8").splitlines()
    assert [json.loads(line)["id"] for line in lines] == dev_ids
    chosen = pipeline.results["select"]
    assert chosen["winner"]["trained_on_heritage"] is False
    assert chosen["winner"][heritage.REPORT]["clips"] == 6
    assert pipeline.results["winner"]["trained_on_heritage"] is False
    card = (pipeline.hub / WINNER_REPO / "README.md").read_text()
    assert "It was not trained on the synthetic heritage clips" in card
    assert "Heritage dev slice (synthetic)" in card
    found = chosen["winner"][selection.NEAR_TIE]
    assert found["reason"] in card
    assert pipeline.results["winner"][selection.NEAR_TIE] == found


def test_a_run_with_heritage_on_trains_on_the_clips_that_are_not_held_out(
    pipeline, monkeypatch, capsys
):
    seen = {}
    real = stages.Trainer

    def spy(adapter, clips, durations, clip_ids, *arguments, **options):
        seen["ids"] = list(clip_ids)
        return real(adapter, clips, durations, clip_ids, *arguments, **options)

    monkeypatch.setattr(stages, "Trainer", spy)
    name = run_name(COHERE, "on", "off", 1, None, "off", "on")
    run_dir = _other_drive(pipeline, "heritage-drive", name)
    assert run_dir.name.endswith("--epochs-1--heritage-on")
    summary = stages.run_train(
        base_key=COHERE,
        stores_dir=pipeline.stores,
        run_dir=run_dir,
        heritage_on=True,
        model_ref=str(pipeline.tiny[COHERE]),
        epochs=1,
        batch_size=4,
        learning_rate=1e-3,
        dev_max_new_tokens=8,
        pause_word_limit=OPEN,
    )
    assert summary["finished"] is True and summary["heritage_on"] is True
    assert summary["train_clips"] == 24 + 12
    assert summary["settings"]["sources"] == (
        "mixat_train",
        "casablanca_uae_validation",
        "heritage_train",
    )
    record = json.loads((run_dir / stages.RUN).read_text(encoding="utf-8"))
    assert record["heritage_on"] is True
    # The rule still reads the two dev slices and nothing else.
    assert summary["casablanca_on"] is True
    for entry in summary["metrics"]:
        assert set(entry["dev_scores"]) == {"mixat_train", "casablanca_uae_validation"}
        assert entry["selection_score"] == pytest.approx(
            selection.selection_score(entry["dev_scores"], True)
        )
        assert entry[heritage.REPORT]["clips"] == 6
    # What was trained on: the heritage train store, and no dev sentence.
    trained = [name for name in seen["ids"] if name.startswith("hr-")]
    train = ClipStore(store_path(pipeline.stores, heritage.SOURCE, "train"))
    dev = ClipStore(store_path(pipeline.stores, heritage.SOURCE, "dev"))
    assert trained == [record["id"] for record in train.records]
    held_out = {heritage.sentence_of(record["id"]) for record in dev.records}
    assert len(held_out) == 2
    assert not held_out & {heritage.sentence_of(name) for name in trained}
    # It is another run than the same settings with heritage off.
    assert summary["fingerprint"] != pipeline.results["cohere"]["fingerprint"]

    # As the winner it carries that fact to the record, the block and the card.
    drive = run_dir.parents[1]
    pushed = stages.run_push_winner(
        drive_dir=drive,
        stores_dir=pipeline.stores,
        work_dir=pipeline.work / "heritage-winner",
        hub_dir=pipeline.work / "heritage-hub",
        dev_max_new_tokens=8,
        export_tolerance=1000.0,
        pause_word_limit=OPEN,
    )
    assert pushed["run"] == name and pushed["trained_on_heritage"] is True
    assert "trained on synthetic heritage clips: yes" in capsys.readouterr().out
    card = (pipeline.work / "heritage-hub" / WINNER_REPO / "README.md").read_text()
    assert "It was also trained on the synthetic heritage training clips" in card


def test_without_heritage_stores_a_run_reports_no_heritage_slice_and_on_is_refused(
    pipeline, tmp_path
):
    stores = tmp_path / "stores"
    shutil.copytree(pipeline.stores, stores)
    shutil.rmtree(stores / heritage.SOURCE)
    options = {
        "base_key": WHISPER,
        "stores_dir": stores,
        "model_ref": str(pipeline.tiny[WHISPER]),
        "batch_size": 4,
        "dev_max_new_tokens": 8,
        "pause_word_limit": OPEN,
    }
    with pytest.raises(SystemExit, match="--heritage on needs the heritage stores"):
        stages.run_train(run_dir=tmp_path / "on", heritage_on=True, **options)
    assert not (tmp_path / "on").exists()
    summary = stages.run_train(run_dir=tmp_path / "off", max_steps=1, **options)
    assert [entry["step"] for entry in summary["metrics"]] == [0]
    assert heritage.REPORT not in summary["metrics"][0]
