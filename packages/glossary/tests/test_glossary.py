"""Checks on glossary.json and on the schema itself."""

import copy
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

PACKAGE_DIR = Path(__file__).resolve().parents[1]

# A well-formed entry used to test the schema. It is test data, not a
# verified glossary term.
SAMPLE_ENTRY = {
    "id": "sample-term",
    "term": "قهوة",
    "variants": ["گهوة"],
    "transliteration": "gahwa",
    "explanation_en": "Test explanation. It has two sentences.",
    "category": "food_hospitality",
    "distinctive": False,
    "al_dhafra_connection": "Test connection.",
    "place": "sample-place",
    "events": ["sample-event"],
    "source_url": "https://example.com/source",
    "status": "needs_review",
}


def load(name: str) -> dict:
    return json.loads((PACKAGE_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def validator() -> Draft202012Validator:
    schema = load("glossary.schema.json")
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


@pytest.fixture(scope="module")
def glossary() -> dict:
    return load("glossary.json")


def document(*entries: dict) -> dict:
    return {"version": 1, "terms": list(entries)}


def test_glossary_matches_the_schema(validator, glossary):
    errors = [
        f"{'/'.join(str(part) for part in error.absolute_path)}: {error.message}"
        for error in validator.iter_errors(glossary)
    ]
    assert errors == []


def test_ids_are_unique(glossary):
    ids = [entry["id"] for entry in glossary["terms"]]
    assert sorted(set(ids)) == sorted(ids)


def test_no_spelling_belongs_to_two_entries(glossary):
    owners: dict[str, str] = {}
    clashes = []
    for entry in glossary["terms"]:
        for spelling in {entry["term"], *entry["variants"]}:
            if spelling in owners:
                clashes.append((spelling, owners[spelling], entry["id"]))
            owners[spelling] = entry["id"]
    assert clashes == []


def test_variants_do_not_repeat_the_main_term(glossary):
    repeats = [
        entry["id"] for entry in glossary["terms"] if entry["term"] in entry["variants"]
    ]
    assert repeats == []


def test_explanations_are_two_sentences_at_most(glossary):
    too_long = [
        entry["id"]
        for entry in glossary["terms"]
        if len(re.findall(r"[.!?](?:\s|$)", entry["explanation_en"])) > 2
    ]
    assert too_long == []


def test_schema_accepts_a_well_formed_entry(validator):
    assert list(validator.iter_errors(document(SAMPLE_ENTRY))) == []


@pytest.mark.parametrize("field", sorted(SAMPLE_ENTRY))
def test_schema_requires_every_field(validator, field):
    entry = copy.deepcopy(SAMPLE_ENTRY)
    del entry[field]
    assert not validator.is_valid(document(entry))


@pytest.mark.parametrize(
    ("field", "bad_value"),
    [
        ("id", "Sample Term"),
        ("term", "gahwa"),
        ("term", "قهوة!"),
        ("term", ""),
        ("variants", ["gahwa"]),
        ("variants", ["گهوة", "گهوة"]),
        ("variants", "گهوة"),
        ("transliteration", ""),
        ("explanation_en", ""),
        ("explanation_en", "x" * 321),
        ("category", "sports"),
        ("distinctive", "true"),
        ("distinctive", 1),
        ("distinctive", None),
        ("al_dhafra_connection", ""),
        ("place", "Sample Place"),
        ("place", ""),
        ("events", "sample-event"),
        ("events", ["sample-event", "sample-event"]),
        ("events", ["Sample Event"]),
        ("events", None),
        ("source_url", "example.com/source"),
        ("source_url", ""),
        ("status", "done"),
    ],
)
def test_schema_rejects_bad_values(validator, field, bad_value):
    entry = copy.deepcopy(SAMPLE_ENTRY)
    entry[field] = bad_value
    assert not validator.is_valid(document(entry))


@pytest.mark.parametrize("flag", [True, False])
def test_schema_accepts_both_distinctive_values(validator, flag):
    entry = {**SAMPLE_ENTRY, "distinctive": flag}
    assert validator.is_valid(document(entry))


def test_schema_rejects_unknown_fields(validator):
    entry = {**SAMPLE_ENTRY, "notes": "extra"}
    assert not validator.is_valid(document(entry))


def test_schema_accepts_a_term_with_no_place_and_no_events(validator):
    entry = {**SAMPLE_ENTRY, "place": None, "events": []}
    assert validator.is_valid(document(entry))


def test_schema_accepts_multi_word_terms_and_empty_variants(validator):
    entry = {**SAMPLE_ENTRY, "term": "مزاينة الإبل", "variants": []}
    assert validator.is_valid(document(entry))


def test_schema_rejects_a_wrong_version(validator):
    assert not validator.is_valid({"version": 2, "terms": []})
