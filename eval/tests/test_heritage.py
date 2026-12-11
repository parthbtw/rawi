import json
from pathlib import Path

import pytest

from rawi_eval import (
    GlossaryTerm,
    TermCount,
    distinctive_terms,
    heritage_term_accuracy,
    load_glossary,
)

# Test fixtures only. The real terms live in packages/glossary/glossary.json.
SADU = GlossaryTerm(id="sadu", term="سدو")
GAHWA = GlossaryTerm(id="gahwa", term="قهوة", variants=("گهوة",))
TAMR = GlossaryTerm(id="tamr", term="تمر")
MAZAYNA = GlossaryTerm(id="mazayna", term="مزاينة")
MAZAYNA_AL_IBL = GlossaryTerm(id="mazayna-al-ibl", term="مزاينة الإبل")
AL_DHAFRA = GlossaryTerm(id="al-dhafra", term="الظفرة")


def test_term_kept_by_the_model_scores_one():
    result = heritage_term_accuracy(["تعلمت سدو من امي"], ["تعلمت سدو من امي"], [SADU])
    assert (result.matched, result.total, result.accuracy) == (1, 1, 1.0)


def test_term_lost_by_the_model_scores_zero():
    result = heritage_term_accuracy(["تعلمت سدو من امي"], ["تعلمت سد من امي"], [SADU])
    assert (result.matched, result.total, result.accuracy) == (0, 1, 0.0)


def test_terms_missing_from_the_reference_are_not_counted():
    # The model saying a term the speaker never said earns nothing.
    result = heritage_term_accuracy(["راح البر"], ["راح سدو"], [SADU])
    assert result.total == 0
    assert result.accuracy is None
    assert result.per_term == {}


def test_a_listed_variant_in_the_model_output_counts_as_a_match():
    result = heritage_term_accuracy(["صب قهوة"], ["صب گهوة"], [GAHWA])
    assert result.accuracy == 1.0


def test_a_listed_variant_in_the_reference_counts_as_present():
    result = heritage_term_accuracy(["صب گهوة"], ["صب قهوة"], [GAHWA])
    assert (result.matched, result.total) == (1, 1)


def test_an_unlisted_spelling_is_a_miss():
    result = heritage_term_accuracy(["صب قهوة"], ["صب كهوة"], [GAHWA])
    assert result.accuracy == 0.0


def test_matching_happens_after_normalisation():
    result = heritage_term_accuracy(["صَبَّ القَهْوَةَ."], ["صب القهوه"], [GAHWA])
    assert result.accuracy == 1.0


@pytest.mark.parametrize(
    "token",
    [
        "السدو",
        "والسدو",
        "بالسدو",
        "للسدو",
        "وللسدو",
        "فالسدو",
        "كالسدو",
        "بسدو",
        "وسدو",
    ],
)
def test_attached_particles_do_not_hide_a_term(token):
    result = heritage_term_accuracy([f"اشتغلت {token} اليوم"], ["اشتغلت سدو"], [SADU])
    assert (result.matched, result.total) == (1, 1)


def test_prefix_matching_can_be_turned_off():
    result = heritage_term_accuracy(
        ["اشتغلت والسدو", "اشتغلت سدو"],
        ["اشتغلت والسدو", "اشتغلت سدو"],
        [SADU],
        allow_prefixes=False,
    )
    assert (result.matched, result.total) == (1, 1)


@pytest.mark.parametrize("word", ["مؤتمر", "تمرين", "مستمر", "تمرة"])
def test_a_term_inside_a_longer_word_is_not_a_match(word):
    result = heritage_term_accuracy([f"هذا {word} مهم"], [f"هذا {word} مهم"], [TAMR])
    assert result.total == 0


def test_a_term_spelled_with_the_article_matches_its_fused_form():
    references = ["رحنا الظفرة", "رحنا للظفرة", "عشنا بالظفرة"]
    result = heritage_term_accuracy(references, references, [AL_DHAFRA])
    assert (result.matched, result.total) == (3, 3)


def test_multi_word_terms_need_every_word_in_order():
    references = ["شاركنا في مزاينة الإبل"]
    hypotheses = ["شاركنا في مزاينة الابد"]
    result = heritage_term_accuracy(references, hypotheses, [MAZAYNA, MAZAYNA_AL_IBL])
    assert result.per_term == {
        "mazayna": TermCount(matched=1, total=1),
        "mazayna-al-ibl": TermCount(matched=0, total=1),
    }
    assert result.accuracy == 0.5


def test_multi_word_terms_allow_a_prefix_on_the_first_word_only():
    result = heritage_term_accuracy(
        ["ومزاينة الإبل قريبه"], ["مزاينة الإبل قريبه"], [MAZAYNA_AL_IBL]
    )
    assert (result.matched, result.total) == (1, 1)


def test_each_occurrence_in_the_reference_is_one_chance():
    said_twice = "سدو امي وسدو جدتي"
    once = heritage_term_accuracy([said_twice], ["سدو امي وسد جدتي"], [SADU])
    assert (once.matched, once.total, once.accuracy) == (1, 2, 0.5)

    extra = heritage_term_accuracy([said_twice], ["سدو سدو سدو"], [SADU])
    assert (extra.matched, extra.total) == (2, 2)


def test_a_term_must_be_in_the_matching_clip_not_just_somewhere():
    references = ["تعلمت سدو", "راح البر"]
    hypotheses = ["تعلمت سد", "راح سدو"]
    result = heritage_term_accuracy(references, hypotheses, [SADU])
    assert (result.matched, result.total) == (0, 1)


def test_counts_are_pooled_across_clips_and_terms():
    references = ["صب قهوة وجاب تمر", "السدو حرفه", "ما فيه شي"]
    hypotheses = ["صب قهوة وجاب ثمر", "السدو حرفه", "ما فيه شي"]
    result = heritage_term_accuracy(references, hypotheses, [SADU, GAHWA, TAMR])
    assert (result.matched, result.total) == (2, 3)
    assert result.accuracy == pytest.approx(2 / 3)
    assert result.per_term == {
        "gahwa": TermCount(matched=1, total=1),
        "tamr": TermCount(matched=0, total=1),
        "sadu": TermCount(matched=1, total=1),
    }


def test_an_empty_glossary_gives_no_score():
    result = heritage_term_accuracy(["سدو"], ["سدو"], [])
    assert result.accuracy is None


def test_mismatched_lengths_are_rejected():
    with pytest.raises(ValueError, match="1 references but 2 hypotheses"):
        heritage_term_accuracy(["سدو"], ["سدو", "سدو"], [SADU])


def test_load_glossary_reads_terms_and_variants(tmp_path):
    path = tmp_path / "glossary.json"
    path.write_text(
        json.dumps(
            {
                "version": 1,
                "terms": [
                    {
                        "id": "gahwa",
                        "term": "قهوة",
                        "variants": ["گهوة"],
                        "transliteration": "gahwa",
                        "explanation_en": "Test explanation.",
                        "category": "food_hospitality",
                        "al_dhafra_connection": "Test connection.",
                        "source_url": "https://example.com/source",
                        "status": "needs_review",
                    }
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    # No distinctive flag means not distinctive. needs_review means unverified.
    assert load_glossary(path) == [
        GlossaryTerm(id="gahwa", term="قهوة", variants=("گهوة",), verified=False)
    ]


def _entry(term_id: str, term: str, **fields) -> dict:
    return {"id": term_id, "term": term, "variants": [], **fields}


def test_load_glossary_reads_the_distinctive_flag_and_the_status(tmp_path):
    path = tmp_path / "glossary.json"
    entries = [
        _entry("sadu", "سدو", distinctive=True, status="verified"),
        _entry("tamr", "تمر", distinctive=False, status="verified"),
        _entry("razeef", "رزيف", distinctive=True, status="needs_review"),
        # Only a real true counts, so a stray string cannot switch the flag on.
        _entry("majlis", "مجلس", distinctive="yes"),
    ]
    path.write_text(json.dumps({"version": 1, "terms": entries}), encoding="utf-8")

    terms = {term.id: term for term in load_glossary(path)}

    assert (terms["sadu"].distinctive, terms["sadu"].verified) == (True, True)
    assert (terms["tamr"].distinctive, terms["tamr"].verified) == (False, True)
    assert (terms["razeef"].distinctive, terms["razeef"].verified) == (True, False)
    assert (terms["majlis"].distinctive, terms["majlis"].verified) == (False, True)


def test_distinctive_terms_keeps_verified_distinctive_terms_only():
    sadu = GlossaryTerm(id="sadu", term="سدو", distinctive=True)
    razeef = GlossaryTerm(id="razeef", term="رزيف", distinctive=True, verified=False)
    assert distinctive_terms([sadu, TAMR, razeef]) == [sadu]


def test_everyday_words_do_not_count_towards_the_distinctive_score():
    sadu = GlossaryTerm(id="sadu", term="سدو", distinctive=True)
    references = ["السدو والتمر", "تمر وتمر"]
    hypotheses = ["السد والتمر", "تمر وتمر"]
    everything = heritage_term_accuracy(references, hypotheses, [sadu, TAMR])
    distinctive = heritage_term_accuracy(
        references, hypotheses, distinctive_terms([sadu, TAMR])
    )
    # The easy everyday word hides that the one heritage term was lost.
    assert (everything.matched, everything.total) == (3, 4)
    assert (distinctive.matched, distinctive.total) == (0, 1)


def test_load_glossary_reads_the_repo_glossary():
    repo_glossary = (
        Path(__file__).resolve().parents[2] / "packages" / "glossary" / "glossary.json"
    )
    terms = load_glossary(repo_glossary)
    assert all(isinstance(term, GlossaryTerm) for term in terms)
    assert len({term.id for term in terms}) == len(terms)
    # The flag is set by the glossary thread. Here only its type is checked.
    assert all(isinstance(term.distinctive, bool) for term in terms)
