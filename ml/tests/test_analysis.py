import json

import pytest

from rawi_bakeoff.analysis import (
    WAW,
    analyse,
    and_check,
    demo_candidates,
    extra_speech_check,
    join_standalone_and,
    summary_text,
)
from rawi_bakeoff.cli import main
from rawi_bakeoff.config import DATASETS, MODELS
from rawi_bakeoff.scoring import score_run

AND = WAW
WENT = "راح"
SOUQ = "السوق"
BOUGHT = "اشترى"
DATES = "تمر"
CAMEL = "ناقة"


def _save(store, dataset, model, clips):
    """Save (reference, hypothesis, seconds) clips as transcript records."""
    store.append_records(
        dataset,
        model,
        [
            {
                "clip_id": f"{dataset}-{index:05d}",
                "index": index,
                "source_id": f"source-{index}",
                "reference": reference,
                "extra_references": {},
                "hypothesis": hypothesis,
                "duration_s": seconds,
                "model_id": model,
            }
            for index, (reference, hypothesis, seconds) in enumerate(clips)
        ],
    )


@pytest.mark.parametrize(
    ("text", "joined"),
    [
        (f"{WENT} {AND} {BOUGHT} {DATES}", f"{WENT} {AND}{BOUGHT} {DATES}"),
        (f"{AND} {WENT}", f"{AND}{WENT}"),
        # Already attached, and a word that merely starts with waw: unchanged.
        (f"{AND}{WENT} وين", f"{AND}{WENT} وين"),
        # Nothing follows the last waw, so it stays a word.
        (f"{WENT} {AND}", f"{WENT} {AND}"),
        (f"{WENT} {AND} {AND} {BOUGHT}", f"{WENT} {AND}{AND}{BOUGHT}"),
        ("", ""),
    ],
)
def test_join_standalone_and(text, joined):
    assert join_standalone_and(text) == joined


def test_and_check_scores_each_model_as_published_and_joined(store):
    reference = f"{WENT} {SOUQ} {AND} {BOUGHT} {DATES}"
    attached = f"{WENT} {SOUQ} {AND}{BOUGHT} {DATES}"
    _save(
        store, "casablanca_uae_test", "whisper-large-v3", [(reference, attached, 4.0)]
    )
    _save(
        store,
        "casablanca_uae_test",
        "cohere-transcribe-2",
        [(reference, reference, 4.0)],
    )

    check = and_check(store, "casablanca_uae_test")

    assert check["references"]["standalone_and"] == 1
    assert check["references"]["clips_with_standalone_and"] == 1
    assert check["references"]["single_letter_words"] == {AND: 1}
    by_model = {row["model"]: row for row in check["models"]}
    # Attaching "and" costs one substitution and one deletion in five words.
    attached_row = by_model["whisper-large-v3"]
    assert attached_row["wer"] == pytest.approx(2 / 5)
    assert attached_row["wer_joined"] == 0.0
    assert attached_row["reference_words"] == 5
    assert attached_row["reference_words_joined"] == 4
    assert attached_row["standalone_and_in_output"] == 0
    # A model that already agrees with the reference is not changed.
    same_row = by_model["cohere-transcribe-2"]
    assert same_row["wer"] == same_row["wer_joined"] == 0.0
    assert same_row["standalone_and_in_output"] == 1
    assert check["examples"][0]["clip_id"] == "casablanca_uae_test-00000"


def test_metric_version_three_gives_the_joined_numbers_of_the_and_check(store):
    """The no-go rule names version 3 numbers that this check first measured."""
    apart = f"{WENT} {AND} {BOUGHT} {DATES} {AND} {SOUQ}"
    pairs = [
        (apart, f"{WENT} {AND}{BOUGHT} {DATES} {AND}{SOUQ}", 4.0),
        (f"{AND} {WENT} {SOUQ}", f"{WENT} {DATES}", 3.0),
        (f"{BOUGHT} {DATES}", f"{BOUGHT} {AND} {DATES} {AND}", 3.0),
    ]
    _save(store, "casablanca_uae_test", "cohere-transcribe-2", pairs)
    row = and_check(store, "casablanca_uae_test")["models"][0]
    assert row["wer"] != row["wer_joined"]

    records = list(
        store.load_records("casablanca_uae_test", "cohere-transcribe-2").values()
    )
    scores = score_run(
        DATASETS["casablanca_uae_test"],
        MODELS["cohere-transcribe-2"],
        records,
        [],
        requested_clips=None,
        expected_clips=len(records),
        version=3,
    )
    assert scores["wer"]["rate"] == row["wer_joined"]
    assert scores["wer"]["errors"] == row["wer_errors_joined"]
    assert scores["wer"]["reference_length"] == row["reference_words_joined"]
    assert scores["cer"]["rate"] == row["cer_joined"]
    assert scores["plain"]["wer"]["rate"] == row["wer"]
    assert scores["plain"]["wer"]["errors"] == row["wer_errors"]
    assert scores["plain"]["cer"]["rate"] == row["cer"]


def test_and_check_counts_a_failed_clip_as_an_empty_output(store):
    store.append_records(
        "casablanca_uae_test",
        "whisper-large-v3",
        [
            {
                "clip_id": "casablanca_uae_test-00000",
                "index": 0,
                "reference": f"{WENT} {SOUQ}",
                "hypothesis": f"{WENT} {SOUQ}",
                "error": "timed out",
            }
        ],
    )
    (row,) = and_check(store, "casablanca_uae_test")["models"]
    assert row["wer"] == 1.0


def test_demo_candidates_lists_short_clips_with_one_model_clearly_wrong(store):
    said = f"{WENT} {SOUQ} {BOUGHT} {CAMEL}"
    wrong = "هذا كلام غير صحيح"
    clips_good = [
        (said, said, 5.0),  # one model wrong, the other right: a candidate
        (said, said, 40.0),  # too long
        (f"{WENT} {SOUQ}", f"{WENT} {SOUQ}", 5.0),  # too few words
        (f"{said} mall", f"{said} mall", 6.0),  # both right: not a candidate
    ]
    clips_bad = [
        (said, wrong, 5.0),
        (said, wrong, 40.0),
        (f"{WENT} {SOUQ}", wrong, 5.0),
        (f"{said} mall", f"{said} mall", 6.0),
    ]
    _save(store, "mixat_test", "cohere-transcribe-2", clips_good)
    _save(store, "mixat_test", "whisper-large-v3", clips_bad)

    demo = demo_candidates(store, "mixat_test")

    assert demo["considered"] == 2
    assert demo["failed_clips_left_out"] == 0
    (clip,) = demo["clips"]
    assert clip["clip_id"] == "mixat_test-00000"
    assert clip["worst_model"] == "whisper-large-v3"
    assert clip["best_model"] == "cohere-transcribe-2"
    assert clip["worst_wer"] == 1.0 and clip["best_wer"] == 0.0
    assert clip["has_latin_letters"] is False
    assert clip["outputs"]["whisper-large-v3"]["text"] == wrong


def test_demo_candidates_leaves_out_a_clip_whose_transcription_failed(store):
    said = f"{WENT} {SOUQ} {BOUGHT} {CAMEL}"
    wrong = "هذا كلام غير صحيح"
    _save(store, "mixat_test", "cohere-transcribe-2", [(said, said, 5.0)] * 2)
    _save(store, "mixat_test", "whisper-large-v3", [(said, wrong, 5.0)])
    # The second clip timed out for one model. That is not a mishearing.
    store.append_records(
        "mixat_test",
        "whisper-large-v3",
        [
            {
                "clip_id": "mixat_test-00001",
                "index": 1,
                "source_id": "source-1",
                "reference": said,
                "hypothesis": "",
                "duration_s": 5.0,
                "error": "timed out",
            }
        ],
    )

    demo = demo_candidates(store, "mixat_test")

    assert [clip["clip_id"] for clip in demo["clips"]] == ["mixat_test-00000"]
    assert (demo["considered"], demo["failed_clips_left_out"]) == (1, 1)
    text = summary_text({"and_check": [], "demo_candidates": demo, "scores": []})
    assert "1 short clips were left out because a transcription failed" in text
    # The failed clip still counts as an empty output in the aggregate score.
    rows = {row["model"]: row for row in and_check(store, "mixat_test")["models"]}
    assert rows["whisper-large-v3"]["wer"] == 1.0


def test_demo_candidates_needs_two_models(store):
    _save(store, "mixat_test", "whisper-large-v3", [("a b c d", "x", 5.0)])
    assert demo_candidates(store, "mixat_test")["clips"] == []


def test_analyse_command_saves_one_file_and_prints_a_summary(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(tmp_path / "none.json")]
    assert main(["run", *common, "--models", "fake", "--datasets", "sample"]) == 0
    capsys.readouterr()

    assert (
        main(["analyse", "--results-dir", str(results), "--demo-dataset", "sample"])
        == 0
    )

    output = capsys.readouterr().out
    assert '"And" written as a word of its own: Built-in sample (dry run)' in output
    assert "Demo clip candidates: Built-in sample (dry run)" in output
    assert (
        "sample / fake (metric version 3): WER 16.7, CER 9.1, clips 6, failed 0"
        in output
    )
    saved = json.loads(
        (results / "analysis" / "rawi_analysis.json").read_text(encoding="utf-8")
    )
    assert saved["runs"] == [["sample", "fake"]]
    assert saved["scores"][0]["model"] == "fake"
    assert saved["scores"][0]["metric_version"] == 3
    # Nothing was scored under the original metric here, so its table is absent.
    assert saved["results_md"] is None
    assert "| Fake model (dry run) |" in saved["results_md_by_version"]["3"]
    assert saved["and_check"][0]["models"][0]["clips"] == 6


def test_analyse_command_refuses_an_empty_folder(tmp_path, capsys):
    assert main(["analyse", "--results-dir", str(tmp_path / "nothing")]) == 2
    assert "no saved transcripts" in capsys.readouterr().out


def test_summary_text_reads_as_plain_lines(store):
    reference = f"{WENT} {AND} {BOUGHT} {DATES} {CAMEL}"
    _save(store, "mixat_test", "whisper-large-v3", [(reference, "خطأ", 5.0)])
    _save(store, "mixat_test", "cohere-transcribe-2", [(reference, reference, 5.0)])
    text = summary_text(analyse(store, ["mixat_test"], "mixat_test"))
    assert "References: 1 standalone in 1 of 1 clips (5 words)" in text
    assert "whisper-large-v3 | 0 | 100.0 | 100.0 | +0.0" in text
    assert "mixat_test-00000  5.0 s, 5 words" in text
    assert "None found." in text


def test_extra_speech_check_splits_errors_and_flags_clips_all_models_overrun(store):
    short = f"{WENT} {SOUQ}"
    longer = f"{WENT} {SOUQ} {AND}{BOUGHT} {DATES} {CAMEL}"
    clips_a = [
        # Both models wrote three more words than the reference: flagged.
        (short, longer, 6.0),
        # Only this model added words: its own mistake, not flagged.
        (short, longer, 4.0),
        # A dropped word and a swapped word.
        (longer, f"{WENT} {SOUQ} {DATES} {SOUQ}", 5.0),
    ]
    clips_b = [
        (short, f"{longer} {CAMEL}", 6.0),
        (short, short, 4.0),
        (longer, longer, 5.0),
    ]
    _save(store, "mixat_test", "whisper-large-v3", clips_a)
    _save(store, "mixat_test", "cohere-transcribe-2", clips_b)

    check = extra_speech_check(store, "mixat_test")
    assert [row["model"] for row in check["models"]] == [
        "cohere-transcribe-2",
        "whisper-large-v3",
    ]
    whisper = check["models"][1]
    assert (whisper["substitutions"], whisper["deletions"], whisper["insertions"]) == (
        1,
        1,
        6,
    )
    assert whisper["insertion_share_of_errors"] == pytest.approx(6 / 8)
    assert whisper["reference_words"] == 9
    cohere = check["models"][0]
    assert (cohere["substitutions"], cohere["deletions"], cohere["insertions"]) == (
        0,
        0,
        4,
    )

    assert (check["clips"], check["clips_flagged"]) == (3, 1)
    assert check["flagged_clip_ids"] == ["mixat_test-00000"]
    assert check["flagged_reference_words"] == 2
    example = check["examples"][0]
    assert example["fewest_extra_words"] == 3
    assert example["outputs"]["cohere-transcribe-2"] == f"{longer} {CAMEL}"

    text = summary_text(analyse(store, ["mixat_test"], None))
    assert "== Kinds of word error: Mixat test ==" in text
    assert "whisper-large-v3 | 88.9 | 1 | 1 | 6 | 75.0" in text
    assert (
        "at least 3 more words than the reference: 1 of 3 (2 reference words)" in text
    )


def test_extra_speech_check_needs_two_models_to_flag_a_clip(store):
    short = f"{WENT} {SOUQ}"
    _save(store, "mixat_test", "whisper-large-v3", [(short, short * 4 + " a b c", 5.0)])
    check = extra_speech_check(store, "mixat_test")
    assert check["clips_flagged"] == 0
    assert check["models"][0]["insertions"] > 0
