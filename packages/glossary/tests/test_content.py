"""Checks on the glossary content and on its verification record."""

import importlib.util
import json
import re
from collections import Counter
from pathlib import Path

import pytest

PACKAGE_DIR = Path(__file__).resolve().parents[1]


def load(name: str):
    return json.loads((PACKAGE_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def terms() -> list[dict]:
    return load("glossary.json")["terms"]


@pytest.fixture(scope="module")
def evidence() -> dict[str, dict]:
    records = load("evidence.json")
    by_id = {record["id"]: record for record in records}
    assert len(by_id) == len(records), "evidence.json repeats an id"
    return by_id


@pytest.fixture(scope="module")
def check_evidence():
    path = PACKAGE_DIR / "scripts" / "check_evidence.py"
    spec = importlib.util.spec_from_file_location("check_evidence", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_category_has_terms(terms):
    schema = load("glossary.schema.json")
    categories = schema["$defs"]["term"]["properties"]["category"]["enum"]
    counts = Counter(entry["category"] for entry in terms)
    thin = [category for category in categories if counts[category] < 5]
    assert thin == []


def test_every_entry_has_one_evidence_record(terms, evidence):
    assert sorted(evidence) == sorted(entry["id"] for entry in terms)


def test_evidence_status_matches_the_glossary(terms, evidence):
    mismatched = [
        entry["id"]
        for entry in terms
        if evidence[entry["id"]]["status"] != entry["status"]
    ]
    assert mismatched == []


def test_verified_entries_have_full_evidence(terms, evidence):
    incomplete = []
    for entry in terms:
        record = evidence[entry["id"]]
        if entry["status"] != "verified":
            continue
        complete = (
            record["quotes"]
            and record["connection_evidence"]
            and record["spelling_seen_at"]
            and not record["review_note"]
        )
        if not complete:
            incomplete.append(entry["id"])
    assert incomplete == []


def test_entries_that_need_review_say_why(terms, evidence):
    silent = [
        entry["id"]
        for entry in terms
        if entry["status"] == "needs_review"
        and not evidence[entry["id"]]["review_note"]
    ]
    assert silent == []


def test_the_cited_source_is_one_of_the_quoted_pages(terms, evidence):
    unquoted = [
        entry["id"]
        for entry in terms
        if entry["source_url"]
        not in {quote["source_url"] for quote in evidence[entry["id"]]["quotes"]}
    ]
    assert unquoted == []


def test_evidence_passages_are_not_empty(evidence):
    empty = [
        record["id"]
        for record in evidence.values()
        for passage in [*record["quotes"], *record["connection_evidence"]]
        if not passage["quote"].strip()
        or not passage["source_url"].startswith("https://")
    ]
    assert empty == []


def test_transliterations_use_plain_latin_letters(terms):
    odd = [
        entry["id"]
        for entry in terms
        if not re.fullmatch(r"[A-Za-z][A-Za-z' ()-]*", entry["transliteration"])
    ]
    assert odd == []


def test_no_spelling_belongs_to_two_entries_after_normalising(terms, check_evidence):
    # The metric treats ta marbuta and heh, and the alef forms, as the same
    # letter. Two entries must not collide once that is applied.
    owners: dict[str, str] = {}
    clashes = []
    for entry in terms:
        for spelling in {entry["term"], *entry["variants"]}:
            key = check_evidence.normalise_spelling(spelling)
            if owners.get(key, entry["id"]) != entry["id"]:
                clashes.append((spelling, owners[key], entry["id"]))
            owners[key] = entry["id"]
    assert clashes == []
