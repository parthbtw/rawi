"""The training loop: full fine-tune, timed checkpoints and exact resume."""

from __future__ import annotations

import dataclasses
import itertools
import json

import pytest
import torch

from rawi_train.adapters import load_adapter
from rawi_train.checkpoint import (
    COMPLETE,
    MODEL,
    OPTIMIZER,
    free_folder,
    latest_checkpoint,
)
from rawi_train.config import BASES
from rawi_train.data import sample_clips
from rawi_train.trainer import (
    ResumeMismatchError,
    Settings,
    Trainer,
    epoch_batches,
    learning_rate_at,
)


def _settings(base_key, **changes) -> Settings:
    defaults = {
        "base": base_key,
        "model_ref": "tiny",
        "revision": None,
        "batch_size": 4,
        "epochs": 3,
        "learning_rate": 1e-3,
    }
    return Settings(**{**defaults, **changes})


def _trainer(tiny_models, base_key, clips, run_dir, **kwargs) -> Trainer:
    settings = kwargs.pop("settings", None) or _settings(base_key)
    adapter = load_adapter(BASES[base_key].kind, tiny_models[base_key])
    return Trainer(
        adapter,
        clips,
        [clip.duration for clip in clips],
        [clip.id for clip in clips],
        settings,
        run_dir,
        log=lambda line: None,
        **kwargs,
    )


def _weights(trainer: Trainer) -> dict[str, torch.Tensor]:
    return {
        name: parameter.detach().clone()
        for name, parameter in trainer.adapter.model.named_parameters()
    }


def test_an_epoch_uses_every_clip_once_in_an_order_fixed_by_the_seed():
    durations = [float(index % 7) for index in range(50)]
    batches = epoch_batches(durations, batch_size=8, seed=1, epoch=0)
    assert sorted(index for batch in batches for index in batch) == list(range(50))
    assert max(len(batch) for batch in batches) == 8
    assert batches == epoch_batches(durations, batch_size=8, seed=1, epoch=0)
    assert batches != epoch_batches(durations, batch_size=8, seed=1, epoch=1)
    assert batches != epoch_batches(durations, batch_size=8, seed=2, epoch=0)


def test_batches_group_clips_of_similar_length():
    durations = [1.0] * 40 + [20.0] * 40
    batches = epoch_batches(durations, batch_size=8, seed=3, epoch=0)
    mixed = [batch for batch in batches if len({durations[i] for i in batch}) > 1]
    assert len(mixed) <= 2


def test_learning_rate_warms_up_then_falls_to_a_tenth():
    settings = _settings("whisper-large-v3", learning_rate=1.0, warmup_ratio=4 / 104)
    assert learning_rate_at(0, 104, settings) == pytest.approx(0.25)
    assert learning_rate_at(3, 104, settings) == pytest.approx(1.0)
    assert learning_rate_at(54, 104, settings) == pytest.approx(0.55)
    assert learning_rate_at(104, 104, settings) == pytest.approx(0.1)


def test_training_updates_the_weights_and_saves_a_resume_checkpoint(
    tiny_models, base_key, clips, tmp_path
):
    trainer = _trainer(tiny_models, base_key, clips, tmp_path / "run")
    before = _weights(trainer)
    summary = trainer.run(max_steps=2)

    assert summary["step"] == 2
    assert summary["total_steps"] == 6
    assert summary["resumed_from"] is None
    assert len(summary["losses"]) == 2

    unchanged = [
        name
        for name, parameter in trainer.adapter.model.named_parameters()
        if torch.equal(parameter, before[name])
    ]
    if BASES[base_key].kind == "whisper":
        assert unchanged == []
    else:
        # The Cohere loss covers the transcript only, so the word timing
        # heads get no gradient. Everything else moves.
        assert unchanged
        assert all("alignment_head" in name for name in unchanged), unchanged

    checkpoint = latest_checkpoint(tmp_path / "run" / "checkpoints")
    assert checkpoint.name == "step-0000002"
    assert (checkpoint / COMPLETE).is_file()
    assert (checkpoint / MODEL).stat().st_size > 0
    saved = torch.load(checkpoint / OPTIMIZER, weights_only=True)
    assert saved["optimizer"]["state"], "optimizer state is saved"
    log = (tmp_path / "run" / "train_log.jsonl").read_text().splitlines()
    assert [json.loads(line)["step"] for line in log] == [1, 2]


def test_a_resumed_run_ends_exactly_where_an_unbroken_run_ends(
    tiny_models, base_key, clips, tmp_path
):
    unbroken = _trainer(tiny_models, base_key, clips, tmp_path / "unbroken")
    straight = unbroken.run(max_steps=5)

    first = _trainer(tiny_models, base_key, clips, tmp_path / "broken")
    assert first.resume() is False
    part_one = first.run(max_steps=2)
    # A new process: a new model from the base, then the checkpoint.
    second = _trainer(tiny_models, base_key, clips, tmp_path / "broken")
    assert second.resume() is True
    part_two = second.run(max_steps=5)

    assert part_two["resumed_from"] == 2
    assert part_two["step"] == 5
    assert part_one["losses"] + part_two["losses"] == straight["losses"]
    expected = _weights(unbroken)
    for name, parameter in second.adapter.model.named_parameters():
        assert torch.equal(parameter, expected[name]), name


def test_a_run_cut_off_in_the_middle_of_an_epoch_resumes_at_the_next_batch(
    tiny_models, base_key, tmp_path
):
    """Most disconnects land inside an epoch, not at its end."""
    clips = sample_clips(14)
    settings = _settings(base_key, epochs=2)
    unbroken = _trainer(
        tiny_models, base_key, clips, tmp_path / "unbroken", settings=settings
    )
    straight = unbroken.run()
    assert unbroken.steps_per_epoch == 4
    assert straight["step"] == 8

    # Stops inside the first epoch, at its end and inside the second epoch.
    losses = []
    for stop in (1, 3, 4, 5, None):
        part = _trainer(
            tiny_models, base_key, clips, tmp_path / "broken", settings=settings
        )
        part.resume()
        losses += part.run(max_steps=stop)["losses"]

    assert part.step == 8
    assert losses == straight["losses"]
    expected = _weights(unbroken)
    for name, parameter in part.adapter.model.named_parameters():
        assert torch.equal(parameter, expected[name]), name


def test_a_resumed_epoch_starts_at_the_batch_after_the_checkpoint(
    tiny_models, tmp_path
):
    clips = sample_clips(14)
    key = "whisper-large-v3"
    trainer = _trainer(tiny_models, key, clips, tmp_path / "run")
    whole = [batch["labels"] for batch in trainer._loader(0, 0)]
    rest = [batch["labels"] for batch in trainer._loader(0, 3)]
    assert len(whole) == 4 and len(rest) == 1
    assert torch.equal(rest[0], whole[3])


def test_checkpoints_are_written_on_a_timer_and_only_the_newest_is_kept(
    tiny_models, clips, tmp_path
):
    ticks = iter(range(0, 10_000_000, 300))
    trainer = _trainer(
        tiny_models,
        "whisper-large-v3",
        clips,
        tmp_path / "run",
        clock=lambda: float(next(ticks)),
    )
    saved_at = []
    save = trainer.save
    trainer.save = lambda: (saved_at.append(trainer.step), save())[1]
    trainer.run(max_steps=6, checkpoint_minutes=20)

    # The fake clock moves 5 minutes at every reading, so several timed
    # checkpoints are due before the last step, plus the one at the end.
    assert len(saved_at) >= 3
    assert saved_at[-1] == 6
    assert saved_at == sorted(set(saved_at))
    # The newest checkpoint and at most the one before it are on disk. The
    # one before it stays for a while because Drive uploads in the background.
    folders = sorted(path.name for path in (tmp_path / "run" / "checkpoints").iterdir())
    assert folders[-1] == "step-0000006"
    assert len(folders) <= 2


def test_the_checkpoint_before_the_newest_is_removed_after_the_grace_time(
    tiny_models, clips, tmp_path
):
    # Each reading of this clock is two minutes later than the one before.
    ticks = iter(range(0, 10_000_000, 120))
    trainer = _trainer(
        tiny_models,
        "whisper-large-v3",
        clips,
        tmp_path / "run",
        settings=_settings("whisper-large-v3", epochs=8),
        clock=lambda: float(next(ticks)),
    )
    root = tmp_path / "run" / "checkpoints"
    seen = []
    update = trainer._update

    def spy(batch):
        seen.append(len(list(root.iterdir())) if root.is_dir() else 0)
        return update(batch)

    trainer._update = spy
    trainer.run(max_steps=16, checkpoint_minutes=30)

    # While a newer checkpoint is fresh there are two. Ten minutes later the
    # older one is gone, until the next save.
    assert max(seen) == 2
    first_pair = seen.index(2)
    assert 1 in seen[first_pair:]
    later_single = seen.index(1, first_pair)
    assert 2 in seen[later_single:]


def test_the_checkpoint_before_the_newest_is_kept_for_the_whole_grace_time(
    tiny_models, clips, tmp_path
):
    from rawi_train.trainer import GRACE_MINUTES

    # This clock moves one minute per weight update and not otherwise.
    now = [0.0]
    trainer = _trainer(
        tiny_models,
        "whisper-large-v3",
        clips,
        tmp_path / "run",
        settings=_settings("whisper-large-v3", epochs=20, learning_rate=1e-5),
        clock=lambda: now[0],
    )
    root = tmp_path / "run" / "checkpoints"
    held = {}
    update = trainer._update

    def spy(batch):
        # How many checkpoints are on disk when update number `step + 1` starts.
        held[trainer.step + 1] = len(list(root.iterdir())) if root.is_dir() else 0
        now[0] += 60.0
        return update(batch)

    trainer._update = spy
    trainer.run(max_steps=37, checkpoint_minutes=12)

    # Saves start after updates 12, 24 and 36. The checkpoint of update 12 is
    # still there for the full grace time after the save of update 24, and is
    # gone one update later.
    grace = int(GRACE_MINUTES)
    assert held[24] == 1
    assert [held[step] for step in range(25, 25 + grace)] == [2] * grace
    assert held[25 + grace] == 1
    assert held[37] == 2


def test_a_checkpoint_whose_files_did_not_reach_drive_is_skipped(
    tiny_models, clips, tmp_path
):
    """COMPLETE can arrive on Drive before the large files do."""
    from rawi_train.checkpoint import prune_checkpoints, save_checkpoint

    trainer = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    trainer.run(max_steps=1)
    root = tmp_path / "run" / "checkpoints"
    newer = save_checkpoint(
        root, 2, trainer.adapter.model, trainer.optimizer, {"fingerprint": "x"}
    )
    assert latest_checkpoint(root) == newer
    assert len(list(root.iterdir())) == 2

    whole = (newer / MODEL).read_bytes()
    (newer / MODEL).write_bytes(whole[: len(whole) // 2])
    assert latest_checkpoint(root).name == "step-0000001"
    (newer / MODEL).unlink()
    assert latest_checkpoint(root).name == "step-0000001"
    # A checkpoint with every file in place counts only once it is marked done.
    (newer / MODEL).write_bytes(whole)
    assert latest_checkpoint(root) == newer
    (newer / COMPLETE).unlink()
    assert latest_checkpoint(root).name == "step-0000001"

    again = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    assert again.resume() is True
    assert again.step == 1
    prune_checkpoints(root)
    assert [path.name for path in root.iterdir()] == ["step-0000001"]


def test_a_checkpoint_cut_off_while_writing_is_never_loaded(
    tiny_models, clips, tmp_path
):
    trainer = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    trainer.run(max_steps=1)
    root = tmp_path / "run" / "checkpoints"
    cut_off = root / "step-0000009"
    cut_off.mkdir()
    (cut_off / MODEL).write_bytes(b"half a file")
    assert latest_checkpoint(root).name == "step-0000001"

    again = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    assert again.resume() is True
    assert again.step == 1


def test_a_run_folder_of_another_run_is_refused(tiny_models, clips, tmp_path):
    key = "whisper-large-v3"
    _trainer(tiny_models, key, clips, tmp_path / "run").run(max_steps=1)

    other_rate = _settings(key, learning_rate=5e-4)
    changed = _trainer(tiny_models, key, clips, tmp_path / "run", settings=other_rate)
    with pytest.raises(ResumeMismatchError, match="other settings"):
        changed.resume()

    fewer_clips = _trainer(tiny_models, key, clips[:6], tmp_path / "run")
    with pytest.raises(ResumeMismatchError):
        fewer_clips.resume()


def test_a_finished_run_does_nothing_when_started_again(tiny_models, clips, tmp_path):
    key = "whisper-large-v3"
    settings = _settings(key, epochs=1)
    first = _trainer(tiny_models, key, clips, tmp_path / "run", settings=settings)
    assert first.run()["step"] == 2
    again = _trainer(tiny_models, key, clips, tmp_path / "run", settings=settings)
    again.resume()
    summary = again.run()
    assert summary["step"] == 2
    assert summary["losses"] == []


def test_a_loss_that_is_not_a_number_stops_the_run(tiny_models, clips, tmp_path):
    trainer = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    trainer.adapter.loss = lambda batch: torch.tensor(float("nan"), requires_grad=True)
    with pytest.raises(FloatingPointError):
        trainer.run(max_steps=1)


def test_the_fingerprint_covers_settings_and_training_clips():
    settings = _settings("whisper-large-v3")
    same = settings.fingerprint(["a", "b"])
    assert same == _settings("whisper-large-v3").fingerprint(["a", "b"])
    assert same != settings.fingerprint(["a", "c"])
    for change in ({"seed": 1}, {"batch_size": 8}, {"epochs": 2}, {"revision": "x"}):
        assert same != dataclasses.replace(settings, **change).fingerprint(["a", "b"])


def test_deleting_a_checkpoint_empties_its_files_first(tmp_path, monkeypatch):
    """Google Drive keeps deleted files in its bin, so they must be empty."""
    folder = tmp_path / "step-0000001"
    folder.mkdir()
    (folder / MODEL).write_bytes(b"x" * 1000)
    sizes_when_removed = []
    import shutil

    real_rmtree = shutil.rmtree

    def spy(path, **kwargs):
        sizes_when_removed.extend(p.stat().st_size for p in path.rglob("*"))
        real_rmtree(path, **kwargs)

    monkeypatch.setattr(shutil, "rmtree", spy)
    free_folder(folder)
    assert sizes_when_removed == [0]
    assert not folder.exists()


def test_a_checkpoint_is_not_started_without_room_for_it(
    tiny_models, clips, tmp_path, monkeypatch
):
    import shutil
    from collections import namedtuple

    from rawi_train.checkpoint import NoSpaceError, checkpoint_bytes

    trainer = _trainer(tiny_models, "whisper-large-v3", clips, tmp_path / "run")
    needed = checkpoint_bytes(trainer.adapter.model)
    assert needed == 3 * 4 * trainer.adapter.parameter_count()
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(shutil, "disk_usage", lambda path: usage(10, 10, needed - 1))
    with pytest.raises(NoSpaceError, match="GB free"):
        trainer.save()
    assert latest_checkpoint(tmp_path / "run" / "checkpoints") is None


# Dev scoring, the best checkpoint and the two switches.


class _Scripted:
    """A stand-in for dev scoring that returns scripted WER values in order."""

    def __init__(self, mixat, casablanca=None):
        self.mixat = list(mixat)
        self.casablanca = list(casablanca or [40.0] * len(self.mixat))
        self.calls = 0
        self.folders = []

    def __call__(self, adapter, outputs):
        index = self.calls
        self.calls += 1
        self.folders.append(outputs.name)
        # The scripted numbers are the joined WER the rule reads. The plain
        # WER runs the other way, so a rule that read it would choose badly.
        return {
            "mixat_train": {
                "wer": 100.0 - self.mixat[index],
                "cer": 45.0,
                "joined_wer": self.mixat[index],
                "joined_cer": 5.0,
            },
            "casablanca_uae_validation": {
                "wer": 100.0 - self.casablanca[index],
                "cer": 41.0,
                "joined_wer": self.casablanca[index],
                "joined_cer": 9.0,
            },
        }


_BOTH = ("mixat_train", "casablanca_uae_validation")


def test_dev_scoring_runs_before_training_inside_epochs_and_at_the_end(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    scripted = _Scripted([30, 20, 18, 19, 17, 21, 22])
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    trainer = _trainer(
        tiny_models, key, clips, tmp_path / "run", settings=settings, evaluator=scripted
    )
    summary = trainer.run()

    # Two steps per epoch, three epochs: scored at steps 0, 2, 4 and 6.
    assert [entry["step"] for entry in summary["metrics"]] == [0, 2, 4, 6]
    assert scripted.folders == [f"step-{step:07d}" for step in (0, 2, 4, 6)]
    assert summary["finished"] is True
    assert summary["best"]["step"] == 4
    assert summary["best"]["selection_score"] == pytest.approx((18 + 40) / 2)
    lines = (tmp_path / "run" / "metrics.jsonl").read_text().splitlines()
    assert [json.loads(line)["step"] for line in lines] == [0, 2, 4, 6]

    twice = _settings(key, sources=_BOTH, evals_per_epoch=2)
    other = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "twice",
        settings=twice,
        evaluator=_Scripted([30] * 7),
    )
    assert [entry["step"] for entry in other.run()["metrics"]] == list(range(7))


def test_the_unchanged_base_is_scored_and_is_never_the_best_checkpoint(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    scripted = _Scripted([10, 50, 60, 70])
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    trainer = _trainer(
        tiny_models, key, clips, tmp_path / "run", settings=settings, evaluator=scripted
    )
    summary = trainer.run()
    assert summary["metrics"][0]["step"] == 0
    assert summary["best"]["step"] == 2


def test_the_best_checkpoint_is_a_whole_model_and_the_one_before_it_is_kept(
    tiny_models, base_key, clips, tmp_path
):
    scripted = _Scripted([30, 20, 25, 15])
    settings = _settings(base_key, sources=_BOTH, evals_per_epoch=1)
    run_dir = tmp_path / "run"
    trainer = _trainer(
        tiny_models, base_key, clips, run_dir, settings=settings, evaluator=scripted
    )
    summary = trainer.run()

    best = json.loads((run_dir / "best.json").read_text())
    assert best["step"] == 6 and best == summary["best"]
    # The best checkpoint before this one is kept in the other slot.
    previous = json.loads((run_dir / "best-previous.json").read_text())
    assert previous["step"] == 2
    assert {best["folder"], previous["folder"]} == {"best-a", "best-b"}
    assert (run_dir / previous["folder"] / "model.safetensors").is_file()
    reloaded = load_adapter(BASES[base_key].kind, run_dir / best["folder"])
    for (name, saved), (_, live) in zip(
        reloaded.model.named_parameters(),
        trainer.adapter.model.named_parameters(),
        strict=True,
    ):
        assert torch.equal(saved, live), name
    # A finished run that kept its best checkpoint writes no resume point.
    assert latest_checkpoint(run_dir / "checkpoints") is None


def test_with_casablanca_off_the_best_checkpoint_is_chosen_on_mixat_alone(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    scripted = _Scripted([30, 20, 21, 22], casablanca=[40, 90, 10, 10])
    settings = _settings(key, sources=("mixat_train",), evals_per_epoch=1)
    trainer = _trainer(
        tiny_models, key, clips, tmp_path / "run", settings=settings, evaluator=scripted
    )
    assert trainer.casablanca_on is False
    best = trainer.run()["best"]
    assert best["step"] == 2
    assert best["selection_score"] == pytest.approx(20.0)
    # Both dev slices are still reported.
    assert set(best["dev_scores"]) == set(_BOTH)


def test_a_resumed_run_keeps_its_dev_scores_and_does_not_score_a_step_twice(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    first_scores = _Scripted([30, 20])
    first = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=first_scores,
    )
    first.run(max_steps=3)
    assert first_scores.calls == 2

    later_scores = _Scripted([25, 15])
    second = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=later_scores,
    )
    assert second.resume() is True
    summary = second.run()

    assert later_scores.folders == ["step-0000004", "step-0000006"]
    assert [entry["step"] for entry in summary["metrics"]] == [0, 2, 4, 6]
    assert summary["best"]["step"] == 6


def test_a_run_cut_off_right_after_a_dev_scoring_does_not_score_that_step_again(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    first_scores = _Scripted([30, 20])
    first = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=first_scores,
    )
    # Step 2 ends an epoch, so it is scored, and the run stops there.
    first.run(max_steps=2)
    assert first_scores.folders == ["step-0000000", "step-0000002"]

    later_scores = _Scripted([25, 15])
    second = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=later_scores,
    )
    assert second.resume() is True
    assert second.step == 2
    summary = second.run()

    assert later_scores.folders == ["step-0000004", "step-0000006"]
    assert [entry["step"] for entry in summary["metrics"]] == [0, 2, 4, 6]
    assert [
        entry["dev_scores"]["mixat_train"]["joined_wer"] for entry in summary["metrics"]
    ] == [
        30,
        20,
        25,
        15,
    ]


def _slow_scoring_run(tiny_models, clips, run_dir, max_steps):
    """A run with one minute per weight update and nine minutes per dev pass,
    which is due after every second update. Returns when each save started
    and at which step."""
    key = "whisper-large-v3"
    now = [0.0]
    scores = _Scripted([30.0] * 40)

    def slow_scoring(adapter, outputs):
        now[0] += 9 * 60.0
        return scores(adapter, outputs)

    trainer = _trainer(
        tiny_models,
        key,
        clips,
        run_dir,
        settings=_settings(
            key, sources=_BOTH, evals_per_epoch=1, epochs=10, learning_rate=1e-5
        ),
        evaluator=slow_scoring,
        clock=lambda: now[0],
    )
    update = trainer._update

    def timed_update(batch):
        now[0] += 60.0
        return update(batch)

    trainer._update = timed_update
    starts, steps = [], []
    save = trainer.save

    def spy():
        starts.append(now[0])
        steps.append(trainer.step)
        return save()

    trainer.save = spy
    trainer.run(max_steps=max_steps, checkpoint_minutes=25)
    return starts, steps, now[0]


def test_dev_scoring_never_pushes_resume_checkpoints_over_30_minutes_apart(
    tiny_models, clips, tmp_path
):
    starts, steps, ended = _slow_scoring_run(tiny_models, clips, tmp_path / "run", 17)

    moments = [0.0, *starts, ended]
    gaps = [later - earlier for earlier, later in itertools.pairwise(moments)]
    assert len(starts) >= 3
    assert max(gaps) <= 30 * 60
    assert steps == sorted(set(steps))
    assert steps[-1] == 17


def test_a_checkpoint_written_before_a_dev_pass_is_not_written_again_at_the_stop(
    tiny_models, clips, tmp_path
):
    # The dev pass after update 4 would end 31 minutes into the run, so the
    # checkpoint of step 4 is written before it, 22 minutes in. The run stops
    # at that step and must not write the same checkpoint a second time.
    starts, steps, _ = _slow_scoring_run(tiny_models, clips, tmp_path / "run", 4)

    assert steps == [4]
    assert starts == [22 * 60.0]


def test_dev_scores_of_another_run_in_the_folder_are_refused(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=_Scripted([30, 20, 20, 20]),
    ).run()
    other = _settings(key, sources=_BOTH, evals_per_epoch=1, noise=True)
    changed = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=other,
        evaluator=_Scripted([30, 20, 20, 20]),
    )
    with pytest.raises(ResumeMismatchError, match="dev scores"):
        changed.run()


def test_the_best_checkpoint_is_not_started_without_room_for_it(
    tiny_models, clips, tmp_path, monkeypatch
):
    import shutil
    from collections import namedtuple

    from rawi_train.checkpoint import NoSpaceError

    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    trainer = _trainer(
        tiny_models,
        key,
        clips,
        tmp_path / "run",
        settings=settings,
        evaluator=_Scripted([30, 20]),
    )
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(shutil, "disk_usage", lambda path: usage(10, 10, 100))
    with pytest.raises(NoSpaceError, match="best"):
        trainer.run()


def test_the_noise_switch_changes_the_training_audio_and_is_part_of_the_run(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    quiet = _trainer(tiny_models, key, clips, tmp_path / "quiet")
    noisy_settings = _settings(key, noise=True)
    noisy = _trainer(
        tiny_models, key, clips, tmp_path / "noisy", settings=noisy_settings
    )
    assert quiet.fingerprint != noisy.fingerprint

    def features(trainer):
        return torch.cat([batch["input_features"] for batch in trainer._loader(0, 0)])

    assert not torch.equal(features(quiet), features(noisy))
    assert torch.equal(features(noisy), features(noisy))
    labels = [batch["labels"] for batch in quiet._loader(0, 0)]
    noisy_labels = [batch["labels"] for batch in noisy._loader(0, 0)]
    assert all(torch.equal(a, b) for a, b in zip(labels, noisy_labels, strict=True))


def test_loader_workers_build_the_same_batches_as_the_main_process(
    tiny_models, base_key, clips, tmp_path
):
    settings = _settings(base_key, noise=True)
    inline = _trainer(tiny_models, base_key, clips, tmp_path / "a", settings=settings)
    workers = _trainer(
        tiny_models, base_key, clips, tmp_path / "b", settings=settings, workers=2
    )
    for one, two in zip(inline._loader(0, 0), workers._loader(0, 0), strict=True):
        assert one.keys() == two.keys()
        for name in one:
            assert torch.equal(one[name], two[name]), name


def test_a_best_checkpoint_that_did_not_reach_drive_falls_back_to_the_one_before(
    tiny_models, clips, tmp_path
):
    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    run_dir = tmp_path / "run"
    first = _trainer(
        tiny_models,
        key,
        clips,
        run_dir,
        settings=settings,
        evaluator=_Scripted([30, 20, 15]),
    )
    first.run(max_steps=5)
    best = json.loads((run_dir / "best.json").read_text())
    assert best["step"] == 4
    # The record reached Drive, the weights it names did not.
    (run_dir / best["folder"] / "model.safetensors").write_bytes(b"cut off")

    later = _Scripted([18])
    second = _trainer(
        tiny_models, key, clips, run_dir, settings=settings, evaluator=later
    )
    assert second.resume() is True
    assert second.best["step"] == 2
    summary = second.run()
    # Step 6 scores 18: better than step 2 (20), so it becomes the best. The
    # lost checkpoint of step 4 is not claimed.
    assert summary["best"]["step"] == 6
    assert (
        run_dir / summary["best"]["folder"] / "model.safetensors"
    ).stat().st_size > 7


def test_a_run_cut_off_before_the_rule_changed_carries_on_under_the_joined_wer(
    tiny_models, clips, tmp_path
):
    """Its records hold the plain WER only. The kept checkpoint looked very
    good by that number and is poor by the joined one, so a later step that
    is better under the rule must replace it."""
    key = "whisper-large-v3"
    run_dir = tmp_path / "run"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    first = _trainer(
        tiny_models,
        key,
        clips,
        run_dir,
        settings=settings,
        evaluator=_Scripted([30, 20]),
    )
    first.run(max_steps=2)

    # Rewrite the records the way a run of before the change left them, and
    # save dev transcripts that are wrong in every word.
    def as_before(record):
        old = {
            name: value
            for name, value in record.items()
            if name not in ("metric_version", "plain_score")
        }
        old["dev_scores"] = {
            name: {"wer": 10.0, "cer": 5.0} for name in record["dev_scores"]
        }
        old["selection_score"], old["tie_break_cer"] = 10.0, 5.0
        return old

    metrics = run_dir / "metrics.jsonl"
    lines = [json.loads(line) for line in metrics.read_text().splitlines()]
    metrics.write_text("".join(json.dumps(as_before(line)) + "\n" for line in lines))
    best = json.loads((run_dir / "best.json").read_text())
    (run_dir / "best.json").write_text(json.dumps(as_before(best)))
    for step in (0, 2):
        folder = run_dir / "dev_outputs" / f"step-{step:07d}"
        folder.mkdir(parents=True)
        for name in _BOTH:
            row = {"id": "x", "reference": "one two", "output": "three four"}
            (folder / f"{name}.jsonl").write_text(json.dumps(row) + "\n")

    second = _trainer(
        tiny_models,
        key,
        clips,
        run_dir,
        settings=settings,
        evaluator=_Scripted([25, 60]),
    )
    assert second.resume() is True
    # The kept checkpoint is now known by its joined score.
    assert second.best["step"] == 2
    assert second.best["selection_score"] == pytest.approx(100.0)
    assert second.best["plain_score"] == pytest.approx(10.0)
    summary = second.run()
    # Step 4 scored (25 + 40) / 2 by the rule: better than 100, worse than
    # the 10 the plain WER had claimed for step 2.
    assert summary["best"]["step"] == 4
    assert summary["best"]["selection_score"] == pytest.approx(32.5)
    # Every dev pass of the run, old or new, is reported under the rule.
    passes = summary["metrics"]
    assert [entry["step"] for entry in passes] == [0, 2, 4, 6]
    assert {entry["metric_version"] for entry in passes} == {3}
    scores = [entry["selection_score"] for entry in passes[:3]]
    assert scores == pytest.approx([100.0, 100.0, 32.5])


# The pauses switch and the pause gate.


class _ScriptedPauses:
    """A stand-in for the pause check that returns scripted numbers in order.

    Each entry is the WER of quiet speech after a wait, the WER of loud
    speech after a wait and the words written on the clips with no speech.
    """

    def __init__(self, checks):
        self.checks = list(checks)
        self.calls = 0

    def __call__(self, adapter, outputs):
        quiet, loud, words = self.checks[self.calls]
        self.calls += 1
        return {
            "quiet_after_wait": {"joined_wer": quiet, "clips": 40},
            "loud_after_wait": {"joined_wer": loud, "clips": 40},
            "no_speech": {"words": words, "clips": 12},
        }


def _gated(tiny_models, clips, run_dir, scores, checks, **kwargs):
    """A run of three epochs with dev passes at steps 0, 2, 4 and 6."""
    key = "whisper-large-v3"
    settings = _settings(key, sources=_BOTH, evals_per_epoch=1)
    trainer = _trainer(
        tiny_models,
        key,
        clips,
        run_dir,
        settings=settings,
        evaluator=_Scripted(scores),
        pause_checker=_ScriptedPauses(checks) if checks else None,
        **kwargs,
    )
    lines = []
    trainer.log = lines.append
    return trainer, lines


def test_a_step_that_fails_the_pause_gate_is_never_the_best_checkpoint(
    tiny_models, clips, tmp_path
):
    """Steps 2 and 6 score best on the dev slices and fail the gate."""
    checks = [(30.0, 20.0, 0), (30.0, 20.0, 4), (30.0, 20.0, 3), (30.5, 20.0, 0)]
    trainer, lines = _gated(tiny_models, clips, tmp_path, [50, 10, 30, 20], checks)
    summary = trainer.run()

    passes = summary["metrics"]
    assert [entry["step"] for entry in passes] == [0, 2, 4, 6]
    assert "gate" not in passes[0]
    limits = {"no_speech": 3, "quiet_after_wait": 30.0, "loud_after_wait": 20.0}
    assert passes[1]["gate"] == {
        "passed": False,
        "limits": limits,
        "failed": ["no_speech"],
    }
    assert passes[2]["gate"] == {"passed": True, "limits": limits, "failed": []}
    assert passes[3]["gate"]["failed"] == ["quiet_after_wait"]
    assert [entry["pause_check"]["no_speech"]["words"] for entry in passes] == [
        0,
        4,
        3,
        0,
    ]
    assert summary["best"]["step"] == 4
    assert summary["best"]["gate"]["passed"] is True
    # Only the one passing step ever wrote weights.
    assert (tmp_path / "best-a" / "model.safetensors").is_file()
    assert not (tmp_path / "best-b").exists()
    assert not (tmp_path / "best-previous.json").exists()
    saved = [json.loads(line) for line in (tmp_path / "metrics.jsonl").open()]
    assert [entry.get("gate", {}).get("passed") for entry in saved] == [
        None,
        False,
        True,
        False,
    ]
    assert any("Step 2 failed the pause gate (no_speech)" in line for line in lines)
    assert any("pause check at step 0" in line for line in lines)
    assert sum("New best checkpoint" in line for line in lines) == 1


def test_among_the_steps_that_pass_the_rule_alone_decides(tiny_models, clips, tmp_path):
    """A passing step that writes more in silence still wins on the WER."""
    checks = [(30.0, 20.0, 0), (10.0, 5.0, 0), (30.0, 20.0, 3), (0.0, 0.0, 0)]
    trainer, _ = _gated(tiny_models, clips, tmp_path, [50, 30, 20, 25], checks)
    summary = trainer.run()
    assert all(entry["gate"]["passed"] for entry in summary["metrics"][1:])
    assert summary["best"]["step"] == 4


def test_the_unchanged_model_sets_the_word_limit_when_it_writes_more_than_three(
    tiny_models, clips, tmp_path
):
    checks = [(30.0, 20.0, 7), (30.0, 20.0, 7), (30.0, 20.0, 8), (30.0, 20.0, 8)]
    trainer, _ = _gated(tiny_models, clips, tmp_path, [50, 30, 20, 10], checks)
    summary = trainer.run()
    assert summary["metrics"][1]["gate"]["limits"]["no_speech"] == 7
    assert summary["best"]["step"] == 2


def test_a_run_in_which_no_step_passes_keeps_no_weights_at_all(
    tiny_models, clips, tmp_path
):
    checks = [(30.0, 20.0, 0)] + [(31.0, 20.0, 0)] * 3
    trainer, _ = _gated(tiny_models, clips, tmp_path, [50, 30, 20, 10], checks)
    summary = trainer.run()
    assert summary["finished"] is True and summary["best"] is None
    # A finished run has nothing to resume, so no resume point is written.
    assert summary["checkpoint"] is None
    assert latest_checkpoint(tmp_path / "checkpoints") is None
    assert not (tmp_path / "best.json").exists()

    # A run that is cut off still writes its resume point.
    other = tmp_path / "cut-off"
    trainer, _ = _gated(tiny_models, clips, other, [50, 30, 20, 10], checks)
    summary = trainer.run(max_steps=3)
    assert summary["finished"] is False and summary["best"] is None
    assert latest_checkpoint(other / "checkpoints").name == "step-0000003"


def test_a_run_begun_before_the_gate_cannot_pass_it_after_a_resume(
    tiny_models, clips, tmp_path
):
    """Its unchanged model was never measured, so there are no limits."""
    first, _ = _gated(tiny_models, clips, tmp_path, [50, 30], checks=None)
    first.run(max_steps=2)
    assert first.best["step"] == 2 and "gate" not in first.best

    second, lines = _gated(
        tiny_models, clips, tmp_path, [20, 10], [(0.0, 0.0, 0), (0.0, 0.0, 0)]
    )
    assert second.resume() is True
    summary = second.run()
    for entry in summary["metrics"][2:]:
        assert entry["gate"] == {
            "passed": False,
            "limits": None,
            "failed": ["the unchanged model was not measured in this run"],
        }
    # The checkpoint kept before the gate stays where it was. It has no
    # verdict, so the selection does not take it for a candidate.
    assert summary["best"]["step"] == 2 and "gate" not in summary["best"]
    assert any("was not measured" in line for line in lines)


def test_a_best_checkpoint_without_a_verdict_is_no_rival_for_one_that_passes(
    tiny_models, clips, tmp_path
):
    checks = [(30.0, 20.0, 0), (30.0, 20.0, 0)]
    first, _ = _gated(tiny_models, clips, tmp_path, [50, 10], checks)
    first.run(max_steps=2)
    best = json.loads((tmp_path / "best.json").read_text())
    assert best["step"] == 2 and best.pop("gate")["passed"] is True
    (tmp_path / "best.json").write_text(json.dumps(best))

    later = [(30.0, 20.0, 0), (30.0, 20.0, 0)]
    second, _ = _gated(tiny_models, clips, tmp_path, [40, 45], later)
    assert second.resume() is True
    summary = second.run()
    # Step 4 scored worse than step 2 and takes its place: it has a verdict.
    assert summary["best"]["step"] == 4


def test_without_a_pause_checker_there_is_no_gate(tiny_models, clips, tmp_path):
    trainer, _ = _gated(tiny_models, clips, tmp_path, [50, 30, 20, 10], checks=None)
    summary = trainer.run()
    assert summary["best"]["step"] == 6
    assert all("pause_check" not in entry for entry in summary["metrics"])


def test_a_run_without_pauses_keeps_the_fingerprint_it_had_before_the_switch():
    import hashlib

    settings = _settings("cohere-transcribe-2", sources=_BOTH)
    ids = ["a", "b", "c"]
    # The fingerprint as it was worked out before the switch existed.
    fields = dataclasses.asdict(settings)
    assert fields.pop("pauses") is False
    clips = hashlib.sha256("\n".join(ids).encode()).hexdigest()
    text = json.dumps({**fields, "clips": clips}, sort_keys=True)
    before = hashlib.sha256(text.encode()).hexdigest()[:16]
    assert settings.fingerprint(ids) == before
    paused = dataclasses.replace(settings, pauses=True)
    assert paused.fingerprint(ids) != before
    assert paused.fingerprint(ids) == dataclasses.replace(
        settings, pauses=True
    ).fingerprint(ids)


def _heard(trainer, epoch):
    """The clips of one epoch, batch by batch, as the collator receives them."""
    batches = []

    def record(clips):
        batches.append(list(clips))
        return {"count": torch.zeros(1)}

    trainer.adapter.collator = record
    list(trainer._loader(epoch, 0))
    return batches


def test_the_pauses_switch_changes_what_training_hears_and_is_part_of_the_run(
    tiny_models, tmp_path
):
    from rawi_train.pauses import epoch_seconds

    key = "whisper-large-v3"
    clips = sample_clips(8) * 8
    plain = _trainer(tiny_models, key, clips, tmp_path / "plain")
    settings = _settings(key, pauses=True)
    paused = _trainer(tiny_models, key, clips, tmp_path / "paused", settings=settings)
    assert plain.fingerprint != paused.fingerprint

    untouched = [clip for batch in _heard(plain, 0) for clip in batch]
    assert all(clip.text for clip in untouched)
    assert max(clip.duration for clip in untouched) < 2.0

    batches = _heard(paused, 0)
    heard = [clip for batch in batches for clip in batch]
    assert len(heard) == len(clips)
    silent = [clip for clip in heard if not clip.text]
    assert silent and all(clip.id.endswith("+no-speech") for clip in silent)
    assert sum(clip.duration > 3.0 for clip in heard if clip.text) > 10
    assert max(clip.duration for clip in heard) <= 29.5 + 1e-3
    # Every clip has the length that was planned for it.
    planned = epoch_seconds([clip.duration for clip in clips], settings.seed, 0)
    lengths = sorted(clip.duration for clip in heard)
    assert lengths == pytest.approx(sorted(planned), abs=1e-3)
    # Batches are built from those lengths: a batch holds clips of similar
    # length, far closer than clips drawn at random would be.
    spread = [
        max(clip.duration for clip in batch) - min(clip.duration for clip in batch)
        for batch in batches
    ]
    assert sum(spread) / len(spread) < 0.5 * (lengths[-1] - lengths[0])

    # The same epoch is heard the same way again, another epoch is not.
    def audio(batches):
        return [clip.audio for batch in batches for clip in batch]

    again, other = _heard(paused, 0), _heard(paused, 1)
    assert all(
        (a.shape == b.shape) and bool((a == b).all())
        for a, b in zip(audio(batches), audio(again), strict=True)
    )
    assert [clip.id for clip in heard] != [c.id for batch in other for c in batch]


def test_pauses_and_noise_can_be_switched_on_together(tiny_models, tmp_path):
    key = "cohere-transcribe-2"
    clips = sample_clips(8) * 4
    settings = _settings(key, pauses=True, noise=True)
    trainer = _trainer(tiny_models, key, clips, tmp_path, settings=settings)
    heard = [clip for batch in _heard(trainer, 0) for clip in batch]
    assert any(not clip.text for clip in heard)
    assert any(clip.duration > 3.0 for clip in heard if clip.text)


def test_a_run_with_pauses_trains_on_clips_with_no_speech(
    tiny_models, base_key, tmp_path
):
    clips = sample_clips(8) * 3
    settings = _settings(base_key, pauses=True, epochs=1)
    trainer = _trainer(tiny_models, base_key, clips, tmp_path, settings=settings)
    summary = trainer.run()
    assert summary["finished"] is True and len(summary["losses"]) == 6
    assert all(loss == loss and loss < 1e4 for loss in summary["losses"])


def test_the_heritage_dev_report_is_recorded_and_changes_nothing_that_is_kept(
    tiny_models, clips, tmp_path
):
    """Step 4 is best by the rule. Step 6 is far better on the heritage slice."""
    checks = [(30.0, 20.0, 0)] * 4
    scores = [50, 30, 10, 20]
    reports = iter([(60.0, 10), (50.0, 20), (40.0, 30), (5.0, 108)])
    seen = []

    def heritage_dev(adapter, outputs):
        wer, matched = next(reports)
        seen.append(outputs.name)
        return {"joined_wer": wer, "wer": wer, "joined_cer": 1.0, "cer": 1.0} | {
            "terms_matched": matched,
            "terms_total": 108,
            "clips": 90,
        }

    with_report, lines = _gated(
        tiny_models, clips, tmp_path / "with", scores, checks, heritage_dev=heritage_dev
    )
    summary = with_report.run()
    without, _ = _gated(tiny_models, clips, tmp_path / "without", scores, checks)
    plain = without.run()

    assert summary["best"]["step"] == plain["best"]["step"] == 4
    assert seen == ["step-0000000", "step-0000002", "step-0000004", "step-0000006"]
    assert [entry["heritage_dev"]["terms_matched"] for entry in summary["metrics"]] == [
        10,
        20,
        30,
        108,
    ]
    assert all("heritage_dev" not in entry for entry in plain["metrics"])
    assert summary["best"]["heritage_dev"]["joined_wer"] == 40.0
    # The report is not part of what a resume must match.
    assert with_report.fingerprint == without.fingerprint
    assert (
        "heritage dev at step 6: WER 5.0 (plain 5.0) CER 1.0, "
        "108 of 108 distinctive terms"
    ) in lines
    for name in ("selection_score", "tie_break_cer", "plain_score", "dev_scores"):
        assert [entry[name] for entry in summary["metrics"]] == [
            entry[name] for entry in plain["metrics"]
        ]
