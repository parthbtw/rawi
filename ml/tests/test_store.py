import json

from rawi_bakeoff.store import ResultStore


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
    assert store.load_scores("d", "m") is None
    assert store.runs() == []


def test_scores_round_trip_and_runs_are_listed(store: ResultStore):
    store.append_records("d2", "m1", [{"clip_id": "a"}])
    store.append_records("d1", "m2", [{"clip_id": "a"}])
    store.save_scores("d1", "m2", {"wer": {"rate": 0.5}})
    assert store.load_scores("d1", "m2") == {"wer": {"rate": 0.5}}
    assert store.runs() == [("d1", "m2"), ("d2", "m1")]
    # No temporary file is left behind by the atomic write.
    names = sorted(path.name for path in store.run_dir("d1", "m2").iterdir())
    assert names == ["scores.json", "transcripts.jsonl"]
    json.loads(store.scores_path("d1", "m2").read_text(encoding="utf-8"))
