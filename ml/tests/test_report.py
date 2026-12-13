import shutil

import pytest

from rawi_bakeoff.config import DATASETS, DEFAULT_BENCHMARK_MD, MODELS
from rawi_bakeoff.report import (
    END_MARKER,
    START_MARKER,
    collect_scores,
    markers,
    matched_of_total,
    percent,
    results_block,
    side_by_side_html,
    side_by_side_text,
    update_benchmark_md,
)
from rawi_bakeoff.runner import rescore, run_bakeoff
from rawi_bakeoff.store import ResultStore


def _scores(
    model_label,
    dataset,
    wer_rate,
    *,
    heritage=(None, 0),
    clips=10,
    version=1,
    plain_wer=None,
    **extra,
):
    accuracy, total = heritage
    matched = 0 if accuracy is None else round(accuracy * total)
    return {
        "metric_version": version,
        "dataset": dataset,
        "dataset_label": DATASETS[dataset].label,
        "model": model_label,
        "model_label": model_label,
        "model_id": model_label,
        "clips": clips,
        "clips_failed": 0,
        "requested_clips": None,
        "complete": True,
        "wer": {"rate": wer_rate},
        "cer": {"rate": None if wer_rate is None else wer_rate / 2},
        "heritage": {"accuracy": accuracy, "matched": matched, "total": total},
        "alternate_references": {},
        **({} if plain_wer is None else {"plain": {"wer": {"rate": plain_wer}}}),
        **extra,
    }


def test_percent_has_one_decimal_place():
    assert percent(0.12345) == "12.3"
    assert percent(1.5) == "150.0"
    assert percent(0) == "0.0"
    assert percent(None) == "n/a"


def test_the_original_results_block_keeps_the_bake_off_columns():
    block = results_block(
        [_scores("Model A", "mixat_test", 0.25, heritage=(0.5, 8), clips=1585)], 1
    )
    lines = block.splitlines()
    # The table opens by naming the metric version that made it.
    assert lines[0].startswith("Metric version 1. The original bake-off metric.")
    assert lines[2] == (
        "| Model | Test set | WER % | CER % | Heritage term accuracy % "
        "| Clips | Terms |"
    )
    assert lines[4] == "| Model A | Mixat test | 25.0 | 12.5 | 50.0 | 1585 | 8 |"
    assert len(lines) == 5


def test_a_later_results_block_reports_distinctive_terms_as_matched_of_total():
    rows = [
        _scores("Baseline", "heritage_test", 0.4, heritage=(0.25, 191), version=2),
        _scores("Tuned", "heritage_test", 0.2, heritage=(0.75, 191), version=2),
    ]
    block = results_block(rows, 2)
    lines = block.splitlines()
    assert lines[0].startswith("Metric version 2. ")
    assert lines[2] == (
        "| Model | Test set | WER % | CER % | Distinctive heritage terms | Clips |"
    )
    test_set = "Heritage test (synthetic speech, not checked by a native speaker)"
    assert lines[4] == f"| Baseline | {test_set} | 40.0 | 20.0 | 48 of 191 | 10 |"
    assert lines[5] == f"| Tuned | {test_set} | 20.0 | 10.0 | 143 of 191 | 10 |"
    # No bare percentage stands in for the heritage score.
    assert "Heritage term accuracy %" not in block
    # The set is labelled wherever it appears.
    assert "Synthetic speech." in block
    assert "They have not been checked by a native speaker." in block
    assert "Everyday words such as the words for dates or majlis" in block


def test_a_version_three_block_shows_the_joined_and_the_plain_wer():
    rows = [
        _scores("Baseline", "casablanca_uae_test", 0.3, version=3, plain_wer=0.375),
        _scores("Tuned", "casablanca_uae_test", 0.25, version=3, plain_wer=0.26),
    ]
    block = results_block(rows, 3)
    lines = block.splitlines()
    assert lines[0].startswith('Metric version 3. WER and CER after a standalone "and"')
    assert lines[2] == (
        "| Model | Test set | WER % | WER % plain | CER % "
        "| Distinctive heritage terms | Clips |"
    )
    test_set = "Casablanca Emirati test"
    none = "none in the references"
    assert lines[4] == f"| Baseline | {test_set} | 30.0 | 37.5 | 15.0 | {none} | 10 |"
    assert lines[5] == f"| Tuned | {test_set} | 25.0 | 26.0 | 12.5 | {none} | 10 |"
    # The reader is told what the plain column is and why the other is fair.
    assert "WER % plain scores the same transcripts under the rules of metric" in block
    assert "so it is the fair comparison between models" in block
    # An older block has neither the column nor the notes.
    older = results_block([_scores("Model A", "mixat_test", 0.25, version=2)], 2)
    assert "WER % plain" not in older
    assert "fair comparison" not in older
    assert "| No results yet | | | | | | |" in results_block([], 3)


def test_the_synthetic_note_only_appears_with_the_heritage_test_set():
    block = results_block(
        [_scores("Model A", "mixat_test", 0.25, heritage=(0.5, 4), version=2)], 2
    )
    assert "| Model A | Mixat test | 25.0 | 12.5 | 2 of 4 | 10 |" in block
    assert "Synthetic speech" not in block


def test_matched_of_total_says_when_the_references_hold_no_term():
    assert matched_of_total({"matched": 3, "total": 7}) == "3 of 7"
    assert matched_of_total({"matched": 0, "total": 0}) == "none in the references"


def test_results_block_without_results_keeps_the_placeholder_row():
    assert "| No results yet | | | | | | |" in results_block([], 1)
    assert "| No results yet | | | | | |" in results_block([], 2)


def test_each_metric_version_has_markers_of_its_own():
    assert markers(1) == (START_MARKER, END_MARKER)
    assert markers(2) == ("<!-- results-v2:start -->", "<!-- results-v2:end -->")


@pytest.mark.parametrize("version", [2, 3])
def test_the_table_on_the_benchmark_page_opens_as_the_report_writes_it(version):
    """A block edited by hand must not drift from the one the report writes."""
    start, end = markers(version)
    page = DEFAULT_BENCHMARK_MD.read_text(encoding="utf-8")
    assert page.count(start) == 1 and page.count(end) == 1
    on_the_page = page.split(start)[1].split(end)[0].strip().splitlines()
    written = results_block([], version).splitlines()
    placeholder = next(line for line in written if "No results yet" in line)
    opening = written[: written.index(placeholder)]
    assert on_the_page[: len(opening)] == opening
    # The notes under the table stay when rows replace the placeholder.
    for note in written[written.index(placeholder) + 1 :]:
        assert note in on_the_page


def test_results_block_explains_what_a_reader_must_know():
    failed = _scores("Model A", "mixat_test", 0.3, clips_failed=4, complete=False)
    partial = _scores("Model B", "mixat_test", 0.2, requested_clips=5, clips=5)
    block = results_block([failed, partial], 1)
    assert (
        "Model A on Mixat test: 4 clips failed and count as empty transcripts" in block
    )
    assert "Model B on Mixat test: only the first 5 clips were run" in block
    assert "Heritage term accuracy is n/a because no glossary term occurs" in block


def test_results_block_lists_the_alternate_mixat_reference():
    alternate = {"transliteration": {"wer": {"rate": 0.1}, "cer": {"rate": 0.05}}}
    block = results_block(
        [_scores("Model A", "mixat_test", 0.3, alternate_references=alternate)], 1
    )
    assert "| Model A | Mixat test | transliteration | 10.0 | 5.0 |" in block


def test_update_benchmark_md_replaces_only_the_table_of_its_version(tmp_path):
    path = tmp_path / "benchmark.md"
    shutil.copyfile(DEFAULT_BENCHMARK_MD, path)
    before = path.read_text(encoding="utf-8")
    start, end = markers(2)
    row = _scores("Model A", "mixat_test", 0.25, heritage=(0.5, 4), version=2)
    update_benchmark_md(path, results_block([row], 2), 2)
    after = path.read_text(encoding="utf-8")
    assert "| Model A | Mixat test | 25.0 | 12.5 | 2 of 4 |" in after
    # Everything outside the markers is untouched, and that includes the
    # published table of the original bake-off.
    assert after.split(start)[0] == before.split(start)[0]
    assert after.split(end)[1] == before.split(end)[1]
    original = before.split(START_MARKER)[1].split(END_MARKER)[0]
    assert "| Cohere Transcribe 2.0 | Mixat test | 16.5 | 6.2 | 1585 |" in original
    assert after.split(START_MARKER)[1].split(END_MARKER)[0] == original
    # Writing again replaces the table instead of stacking a second one.
    row = _scores("Model B", "mixat_test", 0.5, version=2)
    update_benchmark_md(path, results_block([row], 2), 2)
    again = path.read_text(encoding="utf-8")
    assert "Model A" not in again
    # One table per later version, and this one was not stacked.
    assert again.split(start)[1].split(end)[0].count("| Model |") == 1
    assert again.count("| Distinctive heritage terms |") == before.count(
        "| Distinctive heritage terms |"
    )


def test_update_benchmark_md_refuses_a_file_without_markers(tmp_path):
    path = tmp_path / "benchmark.md"
    path.write_text("# Benchmark\n", encoding="utf-8")
    with pytest.raises(ValueError, match="no results markers for metric version 2"):
        update_benchmark_md(path, "table", 2)
    path.write_text(f"{START_MARKER}\n{END_MARKER}\n", encoding="utf-8")
    # The markers of version 1 are not a place to write a version 2 table.
    with pytest.raises(ValueError, match="no results markers"):
        update_benchmark_md(path, "table", 2)


def test_collect_scores_leaves_out_partial_runs_and_sorts_by_wer(store: ResultStore):
    def save(dataset, model, rate, requested=None, version=1):
        store.append_records(dataset, model, [{"clip_id": "a", "index": 0}])
        store.save_scores(
            dataset,
            model,
            {
                **_scores(model, dataset, rate, version=version),
                "requested_clips": requested,
            },
            version,
        )

    save("casablanca_uae_test", "worse", 0.6)
    save("casablanca_uae_test", "better", 0.4)
    save("mixat_test", "only", 0.9)
    save("mixat_test", "first-look", 0.1, requested=5)
    save("mixat_test", "newer-rules", 0.2, version=2)
    found = [(s["dataset"], s["model_label"]) for s in collect_scores(store, version=1)]
    assert found == [
        ("mixat_test", "only"),
        ("casablanca_uae_test", "better"),
        ("casablanca_uae_test", "worse"),
    ]
    assert len(collect_scores(store, version=1, include_partial=True)) == 4
    # A table never mixes metric versions.
    second = collect_scores(store, version=2)
    assert [s["model_label"] for s in second] == ["newer-rules"]


def test_collect_scores_leaves_out_scores_the_folder_no_longer_backs(
    store: ResultStore,
):
    def save(model, records):
        store.append_records("mixat_test", model, records)
        store.save_scores("mixat_test", model, _scores(model, "mixat_test", 0.3), 1)

    clip = {"clip_id": "a", "index": 0}
    save("same", [{**clip, "model_id": "same"}])
    # The transcripts in this folder were made by another model.
    save("swapped", [{**clip, "model_id": "someone-else"}])
    # The transcripts were made at a revision the scores do not name.
    save("moved", [{**clip, "model_id": "moved", "revision": "a" * 40}])
    # The identity file names another model than the scores do.
    save("renamed", [clip])
    store.save_identity(
        "mixat_test", "renamed", {"model_id": "other", "revision": None}
    )
    # A score file that does not say whose it is.
    save("nameless", [clip])
    nameless = _scores("nameless", "mixat_test", 0.3)
    del nameless["model_id"]
    store.save_scores("mixat_test", "nameless", nameless, 1)
    # A folder copied by hand under another key: its score file still names
    # the key it was saved under.
    save("copied", [{**clip, "model_id": "same"}])
    store.save_scores("mixat_test", "copied", _scores("same", "mixat_test", 0.3), 1)

    assert [s["model_label"] for s in collect_scores(store, version=1)] == ["same"]
    # A folder refused by the caller is left out even when it looks consistent.
    assert collect_scores(store, version=1, exclude={("mixat_test", "same")}) == []


def test_collect_scores_ignores_a_score_file_that_names_another_version(
    store: ResultStore,
):
    store.append_records("mixat_test", "m", [{"clip_id": "a", "index": 0}])
    store.save_scores("mixat_test", "m", _scores("m", "mixat_test", 0.3, version=1), 2)
    assert collect_scores(store, version=2) == []


def test_side_by_side_shows_reference_against_output(store: ResultStore, terms):
    run_bakeoff(store, ["sample"], ["fake"], terms, log=lambda _: None)
    text = side_by_side_text(store, "sample", "fake", clips=2)
    assert "sample-00000  (word error rate 25.0 %)" in text
    assert "reference: من وين يايب هالناقة" in text
    assert "model:     من وين جايب هالناقة" in text
    assert "sample-00002" not in text

    page = side_by_side_html(store.root, "sample", "fake", clips=6)
    assert page.count("<tr>") == 1 + 6
    assert "<th>Fake model (dry run)</th>" in page
    # Mixat's bracket marks must not be read as HTML.
    assert "ال[Business]" in page


def test_side_by_side_marks_a_failed_clip(store: ResultStore, terms):
    store.append_records(
        "sample",
        "fake",
        [
            {
                "clip_id": "sample-00000",
                "index": 0,
                "reference": "هلا",
                "error": "<boom>",
            }
        ],
    )
    rescore(store, DATASETS["sample"], MODELS["fake"], terms, 2)
    assert "[failed: <boom>]" in side_by_side_text(store, "sample", "fake")
    assert "[failed: &lt;boom&gt;]" in side_by_side_html(store.root, "sample", "fake")
