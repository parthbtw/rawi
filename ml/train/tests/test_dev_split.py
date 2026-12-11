"""The dev slices: fixed, seeded, committed and never trained on."""

from __future__ import annotations

import pytest

from rawi_train import dev_split
from rawi_train.config import SOURCES
from rawi_train.screen import ScreenRow


def _row(clip_id, insertions=0, words=10):
    return ScreenRow(
        id=clip_id,
        seconds=4.0,
        reference_words=words,
        substitutions=1,
        deletions=0,
        insertions=insertions,
    )


def test_the_choice_depends_only_on_the_seed_and_the_ids():
    ids = [f"clip-{index:03d}" for index in range(200)]
    chosen = dev_split.choose_dev(ids, 20, seed=1)
    assert len(set(chosen)) == 20
    assert chosen == sorted(chosen)
    assert chosen == dev_split.choose_dev(reversed(ids), 20, seed=1)
    assert chosen != dev_split.choose_dev(ids, 20, seed=2)
    # A clip added to the corpus later moves no other clip in or out, unless
    # it is chosen itself.
    grown = dev_split.choose_dev([*ids, "clip-new"], 20, seed=1)
    assert len(set(grown) - set(chosen)) <= 1


def test_too_few_eligible_clips_is_an_error():
    with pytest.raises(ValueError, match="eligible"):
        dev_split.choose_dev(["a", "b"], 3, seed=1)


def test_flagged_clips_are_never_eligible():
    screen = {"a": _row("a"), "b": _row("b", insertions=9), "c": _row("c")}
    assert dev_split.eligible_ids(screen) == ["a", "c"]


def test_lists_are_written_as_numbers_only_and_read_back(tmp_path, monkeypatch):
    rows = [
        _row(f"mixat_train-{index:05d}", insertions=index % 7) for index in range(60)
    ]
    monkeypatch.setitem(dev_split.DEV_COUNTS, "mixat_train", 10)
    count = dev_split.write_lists("mixat_train", rows, tmp_path)

    assert count == 10
    screen = dev_split.read_screen(dev_split.screen_path("mixat_train", tmp_path))
    assert screen == {row.id: row for row in rows}
    dev_ids = dev_split.read_dev_ids("mixat_train", tmp_path)
    assert dev_ids == dev_split.choose_dev(
        dev_split.eligible_ids(screen), 10, dev_split.DEV_SEED
    )
    table = dev_split.screen_path("mixat_train", tmp_path).read_text()
    assert table.splitlines()[0].split("\t") == [
        "id",
        "seconds",
        "reference_words",
        "substitutions",
        "deletions",
        "insertions",
    ]


def test_screen_output_lines_become_rows_without_their_text(tmp_path):
    path = tmp_path / "screen.jsonl"
    path.write_text(
        '{"id": "x-00001", "seconds": 3.5, "reference_words": 7, "substitutions": 1, '
        '"deletions": 0, "insertions": 5, "output": "some words"}\n\n'
    )
    assert dev_split.rows_from_screen_output(path) == [
        ScreenRow("x-00001", 3.5, 7, 1, 0, 5)
    ]


@pytest.mark.parametrize("source_key", list(SOURCES))
def test_the_committed_dev_list_is_the_seeded_draw_from_the_committed_screen(
    source_key,
):
    """Anyone can rebuild the dev list from the screen table and the seed."""
    screen = dev_split.read_screen(dev_split.screen_path(source_key))
    dev_ids = dev_split.read_dev_ids(source_key)

    assert len(dev_ids) == dev_split.DEV_COUNTS[source_key]
    assert dev_ids == dev_split.choose_dev(
        dev_split.eligible_ids(screen),
        dev_split.DEV_COUNTS[source_key],
        dev_split.DEV_SEED,
    )
    assert not any(screen[clip_id].extra_speech for clip_id in dev_ids)
    prefix = f"{source_key}-"
    assert all(clip_id.startswith(prefix) for clip_id in screen)
    rows = [int(clip_id.removeprefix(prefix)) for clip_id in screen]
    assert max(rows) < SOURCES[source_key].expected_clips
    # Most of the corpus is still there to train on.
    assert len(dev_ids) < 0.25 * len(dev_split.eligible_ids(screen))


def test_no_committed_list_holds_transcript_text():
    for path in sorted(dev_split.LISTS.iterdir()):
        text = path.read_text(encoding="utf-8")
        assert text.isascii(), path.name
