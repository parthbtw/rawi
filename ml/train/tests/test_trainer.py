"""The training loop: full fine-tune, timed checkpoints and exact resume."""

from __future__ import annotations

import dataclasses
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
    settings = _settings("whisper-large-v3", learning_rate=1.0, warmup_steps=4)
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
    folders = sorted(path.name for path in (tmp_path / "run" / "checkpoints").iterdir())
    assert folders == ["step-0000006"]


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
