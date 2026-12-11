import pytest

from rawi_eval import GlossaryTerm, cer, evaluate, wer


def test_identical_text_scores_zero():
    result = wer(["راح الصقار البر"], ["راح الصقار البر"])
    assert result.rate == 0.0
    assert result.hits == 3
    assert result.errors == 0


def test_wer_ignores_differences_the_normaliser_removes():
    result = wer(["ذَهَبَ إلى المدرسةِ."], ["ذهب الي المدرسه"])
    assert result.rate == 0.0


def test_wer_counts_one_substitution_in_three_words():
    result = wer(["راح الصقار البر"], ["راح الصغار البر"])
    assert result.rate == pytest.approx(1 / 3)
    assert (result.substitutions, result.deletions, result.insertions) == (1, 0, 0)


def test_wer_counts_deletions_and_insertions():
    deleted = wer(["واحد اثنين ثلاثه اربعه"], ["واحد ثلاثه اربعه"])
    assert (deleted.substitutions, deleted.deletions, deleted.insertions) == (0, 1, 0)
    assert deleted.rate == pytest.approx(1 / 4)

    inserted = wer(["واحد اثنين"], ["واحد زود اثنين"])
    assert (inserted.substitutions, inserted.deletions, inserted.insertions) == (
        0,
        0,
        1,
    )
    assert inserted.rate == pytest.approx(1 / 2)


def test_wer_is_pooled_over_the_test_set_not_averaged_per_clip():
    references = ["واحد اثنين ثلاثه اربعه", "خمسه سته"]
    hypotheses = ["واحد اثنين ثلاثه سبعه", "خمسه"]
    result = wer(references, hypotheses)
    # 1 substitution + 1 deletion over 6 reference words. The mean of the
    # per-clip rates would be (1/4 + 1/2) / 2 = 0.375 instead.
    assert result.rate == pytest.approx(2 / 6)
    assert result.reference_length == 6
    assert result.pairs_scored == 2


def test_wer_can_exceed_one_when_the_model_inserts_words():
    result = wer(["نعم"], ["نعم هذا كلام زايد"])
    assert result.rate == pytest.approx(3.0)


def test_empty_hypothesis_is_all_deletions():
    result = wer(["راح البر"], [""])
    assert result.rate == 1.0
    assert result.deletions == 2


def test_pairs_with_an_empty_reference_are_skipped_and_counted():
    result = wer(["راح البر", "...", ""], ["راح البر", "كلام", "كلام"])
    assert result.rate == 0.0
    assert result.pairs_scored == 1
    assert result.pairs_skipped == 2


def test_rate_is_none_when_nothing_can_be_scored():
    result = wer(["", "؟"], ["كلام", "كلام"])
    assert result.rate is None
    assert result.pairs_scored == 0
    assert result.pairs_skipped == 2
    assert cer([], []).rate is None


def test_cer_counts_one_missing_letter():
    result = cer(["كتاب"], ["كتب"])
    assert result.rate == pytest.approx(1 / 4)
    assert result.deletions == 1


def test_cer_counts_spaces_as_characters():
    # "ab cd" has 5 characters including the space; one letter is missing.
    result = cer(["ab cd"], ["ab d"])
    assert result.rate == pytest.approx(1 / 5)
    assert result.reference_length == 5


def test_cer_ignores_differences_the_normaliser_removes():
    assert cer(["كِتابٌ، جَميلٌ"], ["كتاب جميل"]).rate == 0.0


def test_cer_is_lower_than_wer_for_a_one_letter_slip():
    references = ["مزاينه الابل"]
    hypotheses = ["مزاينه الابد"]
    assert wer(references, hypotheses).rate == pytest.approx(1 / 2)
    assert cer(references, hypotheses).rate == pytest.approx(1 / 12)


@pytest.mark.parametrize("metric", [wer, cer])
def test_mismatched_lengths_are_rejected(metric):
    with pytest.raises(ValueError, match="2 references but 1 hypotheses"):
        metric(["واحد", "اثنين"], ["واحد"])


@pytest.mark.parametrize("metric", [wer, cer])
def test_bare_strings_are_rejected(metric):
    with pytest.raises(TypeError):
        metric("واحد", "واحد")


def test_evaluate_returns_all_three_metrics():
    terms = [GlossaryTerm(id="sadu", term="سدو")]
    result = evaluate(
        ["تعلمت السدو من امي", "راح البر"],
        ["تعلمت السد من امي", "راح البر"],
        terms,
        metric_version=1,
    )
    assert result.wer.rate == pytest.approx(1 / 6)
    assert result.cer.rate == pytest.approx(1 / 26)
    assert result.heritage.accuracy == 0.0
    assert result.heritage.total == 1
    assert result.metric_version == 1


def test_evaluate_must_be_told_the_metric_version():
    with pytest.raises(TypeError):
        evaluate(["هلا"], ["هلا"], [])
    with pytest.raises(ValueError, match="unknown metric version 99"):
        evaluate(["هلا"], ["هلا"], [], metric_version=99)
