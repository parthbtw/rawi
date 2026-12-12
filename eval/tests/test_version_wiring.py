"""Each metric version scores with its own normaliser.

Versions 1 and 2 share one normaliser, so they cannot show whether the
version that is asked for is the one that is used. These tests give a
version a normaliser of its own for the length of one test and check that
`wer`, `cer` and `evaluate` follow it, and that the defaults stay on
version 1.
"""

from dataclasses import replace

import pytest

from rawi_eval import (
    METRIC_VERSIONS,
    ORIGINAL_METRIC_VERSION,
    MetricVersion,
    cer,
    evaluate,
    wer,
)
from rawi_eval.normalise import normalise, normalise_and_joined

FILLER = "يعني"
REFERENCES = ["رحنا السوق اليوم"]
# One extra word. A normaliser that drops it leaves nothing wrong.
HYPOTHESES = [f"رحنا {FILLER} السوق اليوم"]


def _without_filler(text: str) -> str:
    return " ".join(word for word in normalise(text).split() if word != FILLER)


@pytest.fixture(params=[2, 99], ids=["a known version", "a new version"])
def changed(request, monkeypatch) -> int:
    """A version whose normaliser differs from version 1's, for one test.

    Once it is a known version given new rules, and once a version number
    that does not exist yet, as the next rule change will be.
    """
    number = request.param
    if number in METRIC_VERSIONS:
        version = replace(METRIC_VERSIONS[number], normaliser=_without_filler)
    else:
        version = MetricVersion(
            number=number,
            summary="For this test only: the filler word is dropped.",
            heritage_scope=METRIC_VERSIONS[ORIGINAL_METRIC_VERSION].heritage_scope,
            normaliser=_without_filler,
        )
    monkeypatch.setitem(METRIC_VERSIONS, number, version)
    return number


def test_the_two_normalisers_really_differ():
    assert normalise(HYPOTHESES[0]) != _without_filler(HYPOTHESES[0])
    assert normalise(REFERENCES[0]) == _without_filler(REFERENCES[0])


@pytest.mark.parametrize("metric", [wer, cer])
def test_a_named_version_scores_with_its_own_normaliser(metric, changed):
    original = metric(REFERENCES, HYPOTHESES, metric_version=ORIGINAL_METRIC_VERSION)
    assert original.rate > 0
    assert original.insertions > 0

    named = metric(REFERENCES, HYPOTHESES, metric_version=changed)
    assert named.rate == 0
    assert named.errors == 0


@pytest.mark.parametrize("metric", [wer, cer])
def test_the_default_stays_on_version_one_when_newer_rules_exist(metric, changed):
    default = metric(REFERENCES, HYPOTHESES)
    assert default == metric(
        REFERENCES, HYPOTHESES, metric_version=ORIGINAL_METRIC_VERSION
    )
    # Version 1 counts the extra word. The newer rules would not.
    assert default.rate > 0
    assert default != metric(REFERENCES, HYPOTHESES, metric_version=changed)


def test_evaluate_scores_wer_and_cer_under_the_version_it_is_given(changed):
    original = evaluate(
        REFERENCES, HYPOTHESES, [], metric_version=ORIGINAL_METRIC_VERSION
    )
    assert original.metric_version == ORIGINAL_METRIC_VERSION
    assert original.wer == wer(REFERENCES, HYPOTHESES)
    assert original.cer == cer(REFERENCES, HYPOTHESES)
    assert original.wer.rate > 0 and original.cer.rate > 0

    named = evaluate(REFERENCES, HYPOTHESES, [], metric_version=changed)
    assert named.metric_version == changed
    assert named.wer.rate == 0
    assert named.cer.rate == 0
    assert named.wer == wer(REFERENCES, HYPOTHESES, metric_version=changed)
    assert named.cer == cer(REFERENCES, HYPOTHESES, metric_version=changed)


def test_the_real_versions_are_untouched_after_these_tests():
    assert sorted(METRIC_VERSIONS) == [1, 2, 3]
    assert METRIC_VERSIONS[1].normaliser is normalise
    assert METRIC_VERSIONS[2].normaliser is normalise
    assert METRIC_VERSIONS[3].normaliser is normalise_and_joined
