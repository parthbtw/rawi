import json

import pytest

from rawi_bakeoff.store import ResultStore, RunMismatchError, _repair_tail


def test_records_round_trip_and_the_last_line_for_a_clip_wins(store: ResultStore):
    store.append_records(
        "d", "m", [{"clip_id": "a", "hypothesis": "", "error": "boom"}]
    )
    store.append_records(
        "d",
        "m",
        [{"clip_id": "a", "hypothesis": "هلا"}, {"clip_id": "b", "hypothesis": "x"}],
    )
    records = store.load_records("d", "m")
    assert records == {
        "a": {"clip_id": "a", "hypothesis": "هلا"},
        "b": {"clip_id": "b", "hypothesis": "x"},
    }
    # Arabic is stored as readable text, not as escape codes.
    assert "هلا" in store.transcripts_path("d", "m").read_text(encoding="utf-8")


def test_a_line_cut_short_by_a_disconnect_is_ignored(store: ResultStore):
    store.append_records("d", "m", [{"clip_id": "a", "hypothesis": "x"}])
    with store.transcripts_path("d", "m").open("a", encoding="utf-8") as handle:
        handle.write('{"clip_id": "b", "hypothes')
    assert list(store.load_records("d", "m")) == ["a"]


def test_missing_files_read_as_empty(store: ResultStore):
    assert store.load_records("d", "m") == {}
    assert store.load_scores("d", "m", 1) is None
    assert store.load_identity("d", "m") is None
    assert store.runs() == []


def test_scores_round_trip_and_runs_are_listed(store: ResultStore):
    store.append_records("d2", "m1", [{"clip_id": "a"}])
    store.append_records("d1", "m2", [{"clip_id": "a"}])
    store.save_scores("d1", "m2", {"wer": {"rate": 0.5}}, 1)
    assert store.load_scores("d1", "m2", 1) == {"wer": {"rate": 0.5}}
    assert store.runs() == [("d1", "m2"), ("d2", "m1")]
    # No temporary file is left behind by the atomic write.
    names = sorted(path.name for path in store.run_dir("d1", "m2").iterdir())
    assert names == ["scores.json", "transcripts.jsonl"]
    json.loads(store.scores_path("d1", "m2", 1).read_text(encoding="utf-8"))


def test_each_metric_version_has_score_files_of_its_own(store: ResultStore):
    store.save_scores("d", "m", {"metric_version": 1}, 1)
    store.save_scores("d", "m", {"metric_version": 2}, 2)
    # The original version keeps the file names the first bake-off used.
    assert store.scores_path("d", "m", 1).name == "scores.json"
    assert store.scores_path("d", "m", 2).name == "scores.v2.json"
    assert store.results_md_path(1).name == "benchmark_results.md"
    assert store.results_md_path(2).name == "benchmark_results.v2.md"
    assert store.load_scores("d", "m", 1) == {"metric_version": 1}
    assert store.load_scores("d", "m", 2) == {"metric_version": 2}
    assert store.load_scores("d", "m", 3) is None


REVISION = "a" * 40
OTHER_REVISION = "b" * 40


def test_a_folder_is_accepted_for_the_model_that_made_it(store: ResultStore):
    records = [{"clip_id": "a", "model_id": "org/base"}]
    store.check_identity("d", "m", "org/base", None, records)
    store.save_identity("d", "m", {"model_id": "org/base", "revision": None})
    store.check_identity("d", "m", "org/base", None, records)
    # An empty folder belongs to nobody yet.
    store.check_identity("d", "new", "org/tuned", REVISION, [])


@pytest.mark.parametrize(
    ("model_id", "revision", "said"),
    [
        ("org/tuned", None, "made by org/base, not by org/tuned"),
        ("org/base", REVISION, f"not by org/base at revision {REVISION}"),
    ],
)
def test_transcripts_of_another_model_or_revision_are_refused(
    store: ResultStore, model_id, revision, said
):
    # A folder from before identity files existed: only the transcripts say
    # which model made them.
    records = [{"clip_id": "a", "model_id": "org/base"}]
    with pytest.raises(RunMismatchError, match=said):
        store.check_identity("d", "m", model_id, revision, records)


def test_the_identity_file_alone_is_enough_to_refuse(store: ResultStore):
    store.save_identity("d", "m", {"model_id": "org/tuned", "revision": REVISION})
    store.check_identity("d", "m", "org/tuned", REVISION, [])
    with pytest.raises(RunMismatchError, match=f"at revision {REVISION}, not by"):
        store.check_identity("d", "m", "org/tuned", OTHER_REVISION, [])
    with pytest.raises(RunMismatchError):
        store.check_identity("d", "m", "org/tuned", None, [])


def test_one_transcript_of_another_revision_is_enough_to_refuse(store: ResultStore):
    records = [
        {"clip_id": "a", "model_id": "org/tuned", "revision": REVISION},
        {"clip_id": "b", "model_id": "org/tuned", "revision": OTHER_REVISION},
    ]
    with pytest.raises(RunMismatchError, match=OTHER_REVISION):
        store.check_identity("d", "m", "org/tuned", REVISION, records)


def test_a_line_cut_inside_an_arabic_letter_does_not_stop_the_load(store: ResultStore):
    store.append_records("d", "m", [{"clip_id": "a", "hypothesis": "هلا"}])
    whole = '{"clip_id": "b", "hypothesis": "مرحبا"}'.encode()
    # Cut the second line in the middle of a two byte letter.
    cut = whole[: whole.index("م".encode()) + 1]
    with store.transcripts_path("d", "m").open("ab") as handle:
        handle.write(cut)
    assert list(store.load_records("d", "m")) == ["a"]


def test_appending_after_a_cut_line_does_not_lose_the_new_record(store: ResultStore):
    store.append_records("d", "m", [{"clip_id": "a", "hypothesis": "x"}])
    with store.transcripts_path("d", "m").open("ab") as handle:
        handle.write(b'{"clip_id": "b", "hypothes')
    # The run resumes and transcribes clip b again.
    store.append_records("d", "m", [{"clip_id": "b", "hypothesis": "retried"}])
    records = store.load_records("d", "m")
    assert records["b"]["hypothesis"] == "retried"
    lines = store.transcripts_path("d", "m").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    assert all(json.loads(line) for line in lines)


def test_a_whole_record_missing_only_its_line_break_is_kept(store: ResultStore):
    path = store.transcripts_path("d", "m")
    path.parent.mkdir(parents=True)
    path.write_bytes(b'{"clip_id": "a", "hypothesis": "x"}')
    store.append_records("d", "m", [{"clip_id": "b", "hypothesis": "y"}])
    assert list(store.load_records("d", "m")) == ["a", "b"]


def test_a_file_that_is_only_a_cut_line_is_emptied_before_appending(store: ResultStore):
    path = store.transcripts_path("d", "m")
    path.parent.mkdir(parents=True)
    path.write_bytes(b'{"clip_id": "a", "hyp')
    store.append_records("d", "m", [{"clip_id": "a", "hypothesis": "x"}])
    assert path.read_text(encoding="utf-8") == '{"clip_id": "a", "hypothesis": "x"}\n'


def test_the_tail_repair_finds_the_last_line_with_a_small_window(tmp_path):
    path = tmp_path / "transcripts.jsonl"
    whole = b'{"clip_id": "a", "hypothesis": "' + b"x" * 200 + b'"}\n'
    cut = b'{"clip_id": "b", "hypothesis": "' + b"y" * 200
    path.write_bytes(whole + cut)
    # The window starts far smaller than a line and has to grow.
    _repair_tail(path, window=16)
    assert path.read_bytes() == whole
    # A file that already ends cleanly is left alone.
    _repair_tail(path, window=16)
    assert path.read_bytes() == whole
