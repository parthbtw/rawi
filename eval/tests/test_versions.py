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
UNDER_REVIEW = GlossaryTerm(
    id="yedaa", term="يدعة", distinctive=True, verified=False
)
GLOSSARY = [EVERYDAY, DISTINCTIVE, UNDER_REVIEW]

REFERENCES = ["كلينا تمر في المجلس", "تعلمت السدو من امي", "اليدعة ناقة"]
HYPOTHESES = ["كلينا تمر في المجلس", "تعلمت السد من امي", "اليدعة ناقة"]


def test_the_original_version_is_one_and_stays_available():
    assert ORIGINAL_METRIC_VERSION == 1
    assert 1 in METRIC_VERSIONS
    assert CURRENT_METRIC_VERSION == max(METRIC_VERSIONS)
    assert sorted(METRIC_VERSIONS) == list(range(1, CURRENT_METRIC_VERSION + 1))
    for number, version in METRIC_VERSIONS.items():
        assert version.number == number
        assert version.summary


def test_an_unknown_version_is_refused():
    with pytest.raises(ValueError, match="Known versions: 1, 2"):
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
