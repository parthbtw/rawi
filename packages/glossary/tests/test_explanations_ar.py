"""Checks on explanations-ar.json, the Arabic of each glossary explanation."""

import copy
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

PACKAGE_DIR = Path(__file__).resolve().parents[1]

FIELDS = {
    "explanation": "explanation_en",
    "al_dhafra_connection": "al_dhafra_connection",
}

ARABIC_LETTER = re.compile("[\N{ARABIC LETTER HAMZA}-\N{ARABIC LETTER YEH}]")
LATIN_LETTER = re.compile("[A-Za-z]")
DASHES = (
    "-",
    "\N{HYPHEN}",
    "\N{NON-BREAKING HYPHEN}",
    "\N{FIGURE DASH}",
    "\N{EN DASH}",
    "\N{EM DASH}",
    "\N{HORIZONTAL BAR}",
    "\N{MINUS SIGN}",
)


def load(name: str):
    return json.loads((PACKAGE_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def validator() -> Draft202012Validator:
    schema = load("explanations-ar.schema.json")
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


@pytest.fixture(scope="module")
def arabic() -> dict:
    return load("explanations-ar.json")


@pytest.fixture(scope="module")
def terms() -> list[dict]:
    return load("glossary.json")["terms"]


def errors_of(validator: Draft202012Validator, document: dict) -> list[str]:
    return [
        f"{'/'.join(str(part) for part in error.absolute_path)}: {error.message}"
        for error in validator.iter_errors(document)
    ]


def texts(arabic: dict):
    for entry in arabic["entries"]:
        for field in FIELDS:
            yield entry["id"], field, entry[field]


def test_the_file_matches_its_schema(validator, arabic):
    assert errors_of(validator, arabic) == []


def test_it_says_the_arabic_is_machine_translated(arabic):
    assert arabic["machine_translated"] is True
    assert isinstance(arabic["native_speaker_checked"], bool)


def test_every_glossary_entry_has_arabic_in_the_glossary_order(arabic, terms):
    ids = [entry["id"] for entry in arabic["entries"]]
    assert ids == [term["id"] for term in terms]


def test_the_arabic_was_made_from_the_current_english(arabic, terms):
    # If an English text changes, its Arabic must be translated again before
    # this passes. Until then the app would show the English instead.
    by_id = {term["id"]: term for term in terms}
    stale = [
        f"{entry_id} {field}"
        for entry_id, field, pair in texts(arabic)
        if pair["en"] != by_id[entry_id][FIELDS[field]]
    ]
    assert stale == []


def test_every_arabic_text_is_arabic(arabic):
    problems = []
    for entry_id, field, pair in texts(arabic):
        text = pair["ar"]
        if not ARABIC_LETTER.search(text):
            problems.append(f"{entry_id} {field}: no Arabic letter")
        if LATIN_LETTER.search(text):
            problems.append(f"{entry_id} {field}: Latin letters")
        if any(dash in text for dash in DASHES):
            problems.append(f"{entry_id} {field}: a dash")
        if text != text.strip() or "  " in text:
            problems.append(f"{entry_id} {field}: stray spaces")
    assert problems == []


def test_the_same_english_always_has_the_same_arabic(arabic):
    seen: dict[str, str] = {}
    different = []
    for entry_id, field, pair in texts(arabic):
        first = seen.setdefault(pair["en"], pair["ar"])
        if first != pair["ar"]:
            different.append(f"{entry_id} {field}")
    assert different == []


def test_the_schema_rejects_an_empty_arabic_text(validator, arabic):
    broken = copy.deepcopy(arabic)
    broken["entries"][0]["explanation"]["ar"] = ""
    assert errors_of(validator, broken) != []


def test_the_schema_rejects_a_missing_english_source(validator, arabic):
    broken = copy.deepcopy(arabic)
    del broken["entries"][0]["al_dhafra_connection"]["en"]
    assert errors_of(validator, broken) != []


def test_the_schema_rejects_a_file_not_marked_machine_translated(validator, arabic):
    broken = copy.deepcopy(arabic)
    broken["machine_translated"] = False
    assert errors_of(validator, broken) != []


def test_the_package_exports_the_file():
    package = load("package.json")
    assert package["exports"]["./explanations-ar"] == "./explanations-ar.json"
    assert "explanations-ar.json" in package["files"]
    assert "explanations-ar.schema.json" in package["files"]
