import shutil

import pytest

from rawi_bakeoff.config import DATASETS, DEFAULT_BENCHMARK_MD, MODELS
from rawi_bakeoff.report import (
    END_MARKER,
    START_MARKER,
    collect_scores,
    percent,
    results_block,
    side_by_side_html,
    side_by_side_text,
    update_benchmark_md,
)
from rawi_bakeoff.runner import rescore, run_bakeoff
from rawi_bakeoff.store import ResultStore


def _scores(model_label, dataset, wer_rate, *, heritage=(None, 0), clips=10, **extra):
    accuracy, total = heritage
    return {
        "dataset": dataset,
        "dataset_label": DATASETS[dataset].label,
        "model_label": model_label,
        "clips": clips,
        "clips_failed": 0,
        "requested_clips": None,
        "complete": True,
        "wer": {"rate": wer_rate},
        "cer": {"rate": None if wer_rate is None else wer_rate / 2},
        "heritage": {"accuracy": accuracy, "total": total},
        "alternate_references": {},
        **extra,
    }


def test_percent_has_one_decimal_place():
    assert percent(0.12345) == "12.3"
    assert percent(1.5) == "150.0"
    assert percent(0) == "0.0"
    assert percent(None) == "n/a"


def test_results_block_has_the_benchmark_columns():
    block = results_block(
        [_scores("Model A", "mixat_test", 0.25, heritage=(0.5, 8), clips=1585)]
    )
    lines = block.splitlines()
    assert lines[0] == (
        "| Model | Test set | WER % | CER % | Heritage term accuracy % "
        "| Clips | Terms |"
    )
    assert lines[2] == "| Model A | Mixat test | 25.0 | 12.5 | 50.0 | 1585 | 8 |"
    assert len(lines) == 3


def test_results_block_without_results_keeps_the_placeholder_row():
    assert "| No results yet | | | | | | |" in results_block([])


def test_results_block_explains_what_a_reader_must_know():
    failed = _scores("Model A", "mixat_test", 0.3, clips_failed=4, complete=False)
    partial = _scores("Model B", "mixat_test", 0.2, requested_clips=5, clips=5)
    block = results_block([failed, partial])
    assert (
        "Model A on Mixat test: 4 clips failed and count as empty transcripts" in block
    )
    assert "Model B on Mixat test: only the first 5 clips were run" in block
    assert "Heritage term accuracy is n/a because no glossary term occurs" in block


def test_results_block_lists_the_alternate_mixat_reference():
    alternate = {"transliteration": {"wer": {"rate": 0.1}, "cer": {"rate": 0.05}}}
    block = results_block(
        [_scores("Model A", "mixat_test", 0.3, alternate_references=alternate)]
    )
    assert "| Model A | Mixat test | transliteration | 10.0 | 5.0 |" in block


def test_update_benchmark_md_replaces_only_the_results(tmp_path):
    path = tmp_path / "benchmark.md"
    shutil.copyfile(DEFAULT_BENCHMARK_MD, path)
    before = path.read_text(encoding="utf-8")
    update_benchmark_md(path, results_block([_scores("Model A", "mixat_test", 0.25)]))
    after = path.read_text(encoding="utf-8")
    assert "| Model A | Mixat test | 25.0 |" in after
    assert "No results yet" not in after
    # Everything outside the markers is untouched.
    assert after.split(START_MARKER)[0] == before.split(START_MARKER)[0]
    assert after.split(END_MARKER)[1] == before.split(END_MARKER)[1]
    # Writing again replaces the table instead of stacking a second one.
    update_benchmark_md(path, results_block([_scores("Model B", "mixat_test", 0.5)]))
    again = path.read_text(encoding="utf-8")
    assert "Model A" not in again
    assert again.count("| Model | Test set |") == 1


def test_update_benchmark_md_refuses_a_file_without_markers(tmp_path):
    path = tmp_path / "benchmark.md"
    path.write_text("# Benchmark\n", encoding="utf-8")
    with pytest.raises(ValueError, match="no results markers"):
        update_benchmark_md(path, "table")


def test_collect_scores_leaves_out_partial_runs_and_sorts_by_wer(store: ResultStore):
    def save(dataset, model, rate, requested=None):
        store.append_records(dataset, model, [{"clip_id": "a", "index": 0}])
        store.save_scores(
            dataset,
            model,
            {**_scores(model, dataset, rate), "requested_clips": requested},
        )

    save("casablanca_uae_test", "worse", 0.6)
    save("casablanca_uae_test", "better", 0.4)
    save("mixat_test", "only", 0.9)
    save("mixat_test", "first-look", 0.1, requested=5)
    found = [(s["dataset"], s["model_label"]) for s in collect_scores(store)]
    assert found == [
        ("mixat_test", "only"),
        ("casablanca_uae_test", "better"),
        ("casablanca_uae_test", "worse"),
    ]
    assert len(collect_scores(store, include_partial=True)) == 4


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
    rescore(store, DATASETS["sample"], MODELS["fake"], terms)
    assert "[failed: <boom>]" in side_by_side_text(store, "sample", "fake")
    assert "[failed: &lt;boom&gt;]" in side_by_side_html(store.root, "sample", "fake")
