"""Building the train and dev stores of a source."""

from __future__ import annotations

import json

import pytest

from rawi_train import dev_split, prepare
from rawi_train.data import ClipStore, sample_source_clips
from rawi_train.screen import ScreenRow


def _screen(clips, flagged=()):
    return {
        clip.id: ScreenRow(clip.id, 1.0, 10, 0, 0, 9 if clip.id in flagged else 0)
        for clip in clips
    }


def test_clips_are_sorted_into_train_and_dev_and_the_rest_is_counted():
    clips = sample_source_clips("mixat_train", 10)
    rows = [clips[0], None, *clips[1:8], None]
    screen = _screen(clips[:7], flagged={clips[2].id, clips[3].id})
    dev_ids = [clips[1].id, clips[5].id]

    train, dev, counts = prepare.partition(rows, screen, dev_ids)

    assert [clip.id for clip in dev] == dev_ids
    assert [clip.id for clip in train] == [clips[0].id, clips[4].id, clips[6].id]
    assert counts == {
        "rows": 10,
        "unusable": 2,
        "extra_speech": 2,
        "not_screened": 1,
        "train": 3,
        "dev": 2,
    }
    assert not {clip.id for clip in train} & {clip.id for clip in dev}


def test_a_dev_clip_that_is_flagged_or_missing_stops_the_build():
    clips = sample_source_clips("mixat_train", 4)
    with pytest.raises(prepare.ListMismatchError, match="clean"):
        prepare.partition(clips, _screen(clips, {clips[1].id}), [clips[1].id])
    with pytest.raises(prepare.ListMismatchError, match="clean"):
        prepare.partition(clips, _screen(clips[:2]), [clips[3].id])
    with pytest.raises(prepare.ListMismatchError, match="not in the data"):
        prepare.partition(clips[:2], _screen(clips), [clips[3].id])


@pytest.mark.parametrize("source_key", ["mixat_train", "casablanca_uae_validation"])
def test_sample_stores_hold_out_the_dev_clips_and_the_flagged_clips(
    source_key, tmp_path
):
    report = prepare.prepare_source(source_key, tmp_path, sample=True)
    clips, screen, dev_ids = prepare.sample_source(source_key)

    train = ClipStore(prepare.store_path(tmp_path, source_key, "train"))
    dev = ClipStore(prepare.store_path(tmp_path, source_key, "dev"))
    train_ids = {record["id"] for record in train.records}
    assert [record["id"] for record in dev.records] == dev_ids
    assert not train_ids & set(dev_ids)
    flagged = {clip_id for clip_id, row in screen.items() if row.extra_speech}
    assert not train_ids & flagged
    assert len(train) + len(dev) + len(flagged) == len(clips)
    assert report["train"] == len(train) and report["dev"] == len(dev)
    assert report["extra_speech"] == len(flagged)
    assert report["reused"] is False
    assert all(clip.source == source_key for clip in train)


def test_stores_are_reused_until_the_lists_change(tmp_path, monkeypatch):
    first = prepare.prepare_source("mixat_train", tmp_path, sample=True)
    again = prepare.prepare_source("mixat_train", tmp_path, sample=True)
    assert again["reused"] is True
    assert again["lists_hash"] == first["lists_hash"]

    monkeypatch.setattr(dev_split, "DEV_SEED", dev_split.DEV_SEED + 1)
    changed = prepare.prepare_source("mixat_train", tmp_path, sample=True)
    assert changed["reused"] is False
    assert changed["lists_hash"] != first["lists_hash"]


def test_a_source_with_an_unexpected_number_of_rows_is_refused(tmp_path, monkeypatch):
    clips, screen, dev_ids = prepare.sample_source("mixat_train")
    lists = tmp_path / "lists"
    dev_split.write_screen(dev_split.screen_path("mixat_train", lists), screen.values())
    dev_split.dev_path("mixat_train", lists).write_text("\n".join(dev_ids) + "\n")
    monkeypatch.setattr(prepare, "open_rows", lambda source, **kwargs: clips)
    monkeypatch.setattr(prepare, "clips_from_rows", lambda source, rows: iter(rows))

    with pytest.raises(prepare.ListMismatchError, match="were expected"):
        prepare.prepare_source("mixat_train", tmp_path / "stores", lists=lists)
    assert not (tmp_path / "stores" / "mixat_train" / prepare.REPORT).exists()


def test_real_stores_are_built_from_the_committed_lists(tmp_path, monkeypatch):
    """The real path: rows from the locked loader, ids from `data_lists`."""
    from rawi_train.config import SOURCES

    source = SOURCES["casablanca_uae_validation"]
    screen = dev_split.read_screen(dev_split.screen_path(source.key))
    dev_ids = dev_split.read_dev_ids(source.key)
    made = sample_source_clips(source.key, source.expected_clips)
    opened = []

    def fake_open(spec, *, streaming, token=None):
        opened.append((spec.key, streaming))
        return made

    monkeypatch.setattr(prepare, "open_rows", fake_open)
    monkeypatch.setattr(prepare, "clips_from_rows", lambda spec, rows: iter(rows))
    report = prepare.prepare_source(source.key, tmp_path)

    assert opened == [(source.key, False)]
    dev = ClipStore(prepare.store_path(tmp_path, source.key, "dev"))
    assert [record["id"] for record in dev.records] == dev_ids
    flagged = sum(row.extra_speech for row in screen.values())
    assert report["extra_speech"] == flagged
    assert report["train"] == len(screen) - flagged - len(dev_ids)
    saved = json.loads((tmp_path / source.key / prepare.REPORT).read_text())
    assert saved["train"] == report["train"]
