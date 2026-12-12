import pytest

from rawi_bakeoff.config import DATASETS, MODELS
from rawi_bakeoff.data import sample_clips, sample_fake_outputs
from rawi_bakeoff.scoring import is_done, score_run, transcripts_fingerprint
from rawi_eval import GlossaryTerm

SAMPLE = DATASETS["sample"]
FAKE = MODELS["fake"]


def _records(hypotheses=None, errors=()):
    heard = list(sample_fake_outputs().values()) if hypotheses is None else hypotheses
    records = []
    for clip, hypothesis in zip(sample_clips(), heard, strict=True):
        record = {
            "clip_id": clip.clip_id,
            "index": clip.index,
            "reference": clip.reference,
            "extra_references": dict(clip.extra_references),
            "hypothesis": hypothesis,
            "duration_s": 1.5,
        }
        if clip.index in errors:
            record["error"] = "boom"
        records.append(record)
    return records


def _score(records, terms, expected=6, version=2):
    return score_run(
        SAMPLE,
        FAKE,
        records,
        terms,
        requested_clips=None,
        expected_clips=expected,
        version=version,
    )


def test_sample_scores_match_a_count_by_hand(terms):
    scores = _score(_records(), terms)
    # Five wrong words out of thirty: three swapped words, and the mixed
    # "al Business" written as one Arabic word (one swap and one dropped word).
    assert scores["wer"]["errors"] == 5
    assert scores["wer"]["reference_length"] == 30
    assert scores["wer"]["rate"] == pytest.approx(5 / 30)
    assert 0 < scores["cer"]["rate"] < scores["wer"]["rate"]
    assert scores["clips"] == 6
    assert scores["clips_failed"] == 0
    assert scores["complete"] is True
    assert scores["audio_seconds"] == 9.0
    assert (scores["model"], scores["dataset"]) == ("fake", "sample")
    assert scores["metric_version"] == 2
    assert scores["model_revision"] is None


def test_heritage_terms_are_counted_with_and_without_prefixes(terms):
    heritage = _score(_records(), terms)["heritage"]
    # In the references: al-sadu, mazayna and al-saqqar. The fake model wrote
    # the falconer as "falcon", so it kept two of the three.
    assert (heritage["matched"], heritage["total"]) == (2, 3)
    assert heritage["accuracy"] == pytest.approx(2 / 3)
    assert heritage["per_term"] == {
        "mazayna": {"matched": 1, "total": 1},
        "sadu": {"matched": 1, "total": 1},
        "saqqar": {"matched": 0, "total": 1},
    }
    # Only mazayna stands without the attached article.
    assert heritage["total_without_prefixes"] == 1
    assert heritage["accuracy_without_prefixes"] == 1.0


def test_an_empty_glossary_gives_no_heritage_score():
    heritage = _score(_records(), [])["heritage"]
    assert heritage["accuracy"] is None
    assert heritage["total"] == 0


def test_the_arabic_letter_reference_is_scored_as_an_alternate(terms):
    scores = _score(_records(), terms)
    alternate = scores["alternate_references"]["transliteration"]
    # Against the Arabic letter reference the mixed clip is fully right.
    assert alternate["wer"]["errors"] == 3
    assert alternate["wer"]["reference_length"] == 29
    assert alternate["wer"]["rate"] < scores["wer"]["rate"]


def test_a_failed_clip_counts_as_an_empty_transcript(terms):
    scores = _score(_records(errors={1}), terms)
    assert scores["clips_failed"] == 1
    assert scores["complete"] is False
    # Clip 1 has six reference words, all now counted as missed.
    assert scores["wer"]["errors"] == 5 + 6
    assert scores["heritage"]["matched"] == 1


def test_a_run_missing_clips_is_not_complete(terms):
    scores = _score(_records()[:4], terms)
    assert scores["clips"] == 4
    assert scores["complete"] is False


def test_lookalike_letters_are_counted():
    farsi_yeh = "\N{ARABIC LETTER FARSI YEH}"
    keheh = "\N{ARABIC LETTER KEHEH}"
    hypotheses = [f"عل{farsi_yeh} {keheh}ل{farsi_yeh}", "", "", "", "", ""]
    letters = _score(_records(hypotheses), [])["lookalike_letters"]
    assert letters["hypothesis"] == {"farsi_yeh": 2, "keheh": 1}
    assert letters["reference"] == {"farsi_yeh": 0, "keheh": 0}


def test_is_done_needs_a_record_without_an_error():
    assert is_done({"clip_id": "a", "hypothesis": ""}) is True
    assert is_done({"clip_id": "a", "hypothesis": "", "error": "boom"}) is False
    assert is_done(None) is False


EVERYDAY = "\N{ARABIC LETTER TEH}\N{ARABIC LETTER MEEM}\N{ARABIC LETTER REH}"


def test_version_two_leaves_everyday_words_out_of_the_heritage_score(terms):
    # The last sample clip says "dates" and the fake model writes it right.
    # Counted, that easy word would lift the score from 2 of 3 to 3 of 4.
    glossary = [*terms, GlossaryTerm(id="tamr", term=EVERYDAY, distinctive=False)]
    second = _score(_records(), glossary, version=2)["heritage"]
    assert (second["matched"], second["total"]) == (2, 3)
    assert (second["scope"], second["terms_counted"]) == ("distinctive", 3)
    assert "tamr" not in second["per_term"]

    first = _score(_records(), glossary, version=1)["heritage"]
    assert (first["matched"], first["total"]) == (3, 4)
    assert (first["scope"], first["terms_counted"]) == ("all", 5)


def test_a_term_under_review_is_not_counted_in_version_two(terms):
    glossary = [
        term
        if term.id != "sadu"
        else GlossaryTerm(id="sadu", term=term.term, distinctive=True, verified=False)
        for term in terms
    ]
    heritage = _score(_records(), glossary, version=2)["heritage"]
    assert (heritage["matched"], heritage["total"]) == (1, 2)


def test_versions_one_and_two_give_the_same_wer_and_cer(terms):
    first = _score(_records(), terms, version=1)
    second = _score(_records(), terms, version=2)
    assert first["metric_version"] == 1
    assert first["wer"] == second["wer"]
    assert first["cer"] == second["cer"]
    assert first["alternate_references"] == second["alternate_references"]


def test_an_unknown_metric_version_is_refused(terms):
    with pytest.raises(ValueError, match="unknown metric version 7"):
        _score(_records(), terms, version=7)


def test_the_fingerprint_follows_what_a_score_is_made_from():
    first = {"clip_id": "a", "index": 0, "reference": "x y", "hypothesis": "x y"}
    second = {"clip_id": "b", "index": 1, "reference": "z", "hypothesis": "z"}
    base = transcripts_fingerprint([first, second])

    # The order of the records and extra fields do not matter.
    assert transcripts_fingerprint([second, {**first, "duration_s": 3.0}]) == base
    # A failed clip scores as an empty output whatever its error says.
    failed = transcripts_fingerprint([{**first, "error": "timed out"}, second])
    assert failed == transcripts_fingerprint([{**first, "error": "HTTP 500"}, second])
    # Anything a score is made from changes it.
    assert failed != base
    assert transcripts_fingerprint([{**first, "hypothesis": "x"}, second]) != base
    assert transcripts_fingerprint([{**first, "reference": "x"}, second]) != base
    other = {**first, "extra_references": {"transliteration": "x y"}}
    assert transcripts_fingerprint([other, second]) != base
