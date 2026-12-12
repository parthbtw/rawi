import pytest

from rawi_eval import (
    CURRENT_METRIC_VERSION,
    METRIC_VERSIONS,
    ORIGINAL_METRIC_VERSION,
    GlossaryTerm,
    cer,
    evaluate,
    heritage_terms,
    metric_version,
    wer,
)

EVERYDAY = GlossaryTerm(id="tamr", term="تمر", distinctive=False)
DISTINCTIVE = GlossaryTerm(id="sadu", term="سدو", distinctive=True)
UNDER_REVIEW = GlossaryTerm(id="yedaa", term="يدعة", distinctive=True, verified=False)
GLOSSARY = [EVERYDAY, DISTINCTIVE, UNDER_REVIEW]

REFERENCES = ["كلينا تمر في المجلس", "تعلمت السدو من امي", "اليدعة ناقة"]
HYPOTHESES = ["كلينا تمر في المجلس", "تعلمت السد من امي", "اليدعة ناقة"]


def test_the_original_version_is_one_and_stays_available():
    assert ORIGINAL_METRIC_VERSION == 1
    assert 1 in METRIC_VERSIONS
    assert max(METRIC_VERSIONS) == CURRENT_METRIC_VERSION
    assert sorted(METRIC_VERSIONS) == list(range(1, CURRENT_METRIC_VERSION + 1))
    for number, version in METRIC_VERSIONS.items():
        assert version.number == number
        assert version.summary


def test_an_unknown_version_is_refused():
    with pytest.raises(ValueError, match="Known versions: 1, 2, 3"):
        metric_version(0)


def test_version_one_counts_every_glossary_term():
    assert heritage_terms(GLOSSARY, 1) == GLOSSARY
    result = evaluate(REFERENCES, HYPOTHESES, GLOSSARY, metric_version=1)
    # The everyday word and the term under review both count, and both hide
    # the one distinctive term the model got wrong.
    assert (result.heritage.matched, result.heritage.total) == (2, 3)


def test_version_two_counts_only_verified_distinctive_terms():
    assert heritage_terms(GLOSSARY, 2) == [DISTINCTIVE]
    result = evaluate(REFERENCES, HYPOTHESES, GLOSSARY, metric_version=2)
    assert (result.heritage.matched, result.heritage.total) == (0, 1)
    assert result.metric_version == 2


def test_versions_one_and_two_share_wer_and_cer():
    first = evaluate(REFERENCES, HYPOTHESES, GLOSSARY, metric_version=1)
    second = evaluate(REFERENCES, HYPOTHESES, GLOSSARY, metric_version=2)
    assert first.wer == second.wer
    assert first.cer == second.cer


@pytest.mark.parametrize("metric", [wer, cer])
def test_wer_and_cer_default_to_the_original_rules(metric):
    assert metric(REFERENCES, HYPOTHESES) == metric(
        REFERENCES, HYPOTHESES, metric_version=ORIGINAL_METRIC_VERSION
    )
    with pytest.raises(ValueError, match="unknown metric version"):
        metric(REFERENCES, HYPOTHESES, metric_version=99)


# The same sentence, written the way Casablanca writes "and" and the way a
# model writes it.
AND_APART = ["كل سنه و انتو طيبين", "و العيش و الملح"]
AND_ATTACHED = ["كل سنه وانتو طيبين", "والعيش والملح"]


def test_version_three_joins_a_standalone_and_on_both_sides():
    plain = evaluate(AND_APART, AND_ATTACHED, [], metric_version=2)
    joined = evaluate(AND_APART, AND_ATTACHED, [], metric_version=3)
    # Under the older rules each "and" costs a deletion and a substitution.
    assert plain.wer.errors == 6
    assert plain.wer.reference_length == 9
    # Joined, nothing is wrong and the reference is three words shorter.
    assert joined.wer.errors == 0
    assert joined.wer.reference_length == 6
    assert joined.cer.errors == 0
    assert joined.metric_version == 3
    # The rule is the same whichever side writes it apart.
    assert wer(AND_ATTACHED, AND_APART, metric_version=3).errors == 0
    assert cer(AND_ATTACHED, AND_APART, metric_version=3).errors == 0


def test_version_three_still_charges_a_dropped_or_added_and():
    dropped = wer(["راح و رجع"], ["راح رجع"], metric_version=3)
    assert (dropped.errors, dropped.reference_length) == (1, 2)
    added = wer(["راح رجع"], ["راح ورجع"], metric_version=3)
    assert (added.errors, added.reference_length) == (1, 2)
    # A real mishearing next to an "and" is still an error.
    wrong = wer(["راح و رجع"], ["راح ورقع"], metric_version=3)
    assert wrong.errors == 1


def test_version_three_changes_nothing_when_no_and_stands_alone():
    for metric in (wer, cer):
        assert metric(REFERENCES, HYPOTHESES, metric_version=3) == metric(
            REFERENCES, HYPOTHESES, metric_version=2
        )


def test_version_three_counts_heritage_terms_as_version_two_does():
    assert heritage_terms(GLOSSARY, 3) == [DISTINCTIVE]
    references = ["تعلمت الغزل و السدو من امي", "السدو و التلي"]
    hypotheses = ["تعلمت الغزل والسدو من امي", "السد والتلي"]
    second = evaluate(references, hypotheses, GLOSSARY, metric_version=2)
    third = evaluate(references, hypotheses, GLOSSARY, metric_version=3)
    assert third.heritage == second.heritage
    assert (third.heritage.matched, third.heritage.total) == (1, 2)


def test_the_older_versions_do_not_join_and():
    for number in (1, 2):
        assert wer(AND_APART, AND_ATTACHED, metric_version=number).errors == 6
    assert wer(AND_APART, AND_ATTACHED).errors == 6
