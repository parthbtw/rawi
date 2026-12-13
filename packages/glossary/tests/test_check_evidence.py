"""Checks on the script that compares evidence.json with the source pages."""

import importlib.util
import urllib.error
from pathlib import Path

import pytest

PACKAGE_DIR = Path(__file__).resolve().parents[1]

PAGE = (
    "<html><head><title>Ignored</title><style>p { color: red }</style></head>"
    "<body><p>The <a href='/x'>bisht</a> , a cloak\N{NO-BREAK SPACE}worn by men"
    '<sup class="reference">[1]</sup> ( on special occasions ) .</p>'
    "<p>\N{LEFT DOUBLE QUOTATION MARK}It\N{RIGHT SINGLE QUOTATION MARK}s "
    "woven\N{RIGHT DOUBLE QUOTATION MARK} &amp; dyed.</p>"
    '<h2>الثريد</h2><span class="mw-editsection"><span>[</span><a href="/e">'
    "<span>edit</span></a><span>]</span></span>"
    "<p>هو من الأكلات الشعبية</p>"
    "<p>النَّهّام يُغنّي في السفينة</p></body></html>"
)

GLOSSARY = {
    "terms": [
        {"id": "bisht", "term": "بشت", "variants": []},
        {"id": "naham", "term": "نهام", "variants": ["نهامة"]},
    ]
}


def record(entry_id: str, quote: str, seen_at: str = "") -> dict:
    return {
        "id": entry_id,
        "quotes": [{"source_url": "https://example.com/page", "quote": quote}],
        "connection_evidence": [],
        "spelling_seen_at": seen_at,
    }


@pytest.fixture(scope="module")
def script():
    path = PACKAGE_DIR / "scripts" / "check_evidence.py"
    spec = importlib.util.spec_from_file_location("check_evidence", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_html_to_text_drops_markup_styles_and_footnotes(script):
    text = script.normalise_text(script.html_to_text(PAGE))
    assert "color: red" not in text
    assert "Ignored" not in text
    assert "[1]" not in text
    assert text.startswith("The bisht, a cloak worn by men (on special occasions).")


@pytest.mark.parametrize(
    "quote",
    [
        "The bisht, a cloak worn by men",
        "worn by men (on special occasions).",
        '"It\'s woven" & dyed.',
        "النهام يغني في السفينة",
        "الثريد هو من الأكلات الشعبية",
    ],
)
def test_quote_is_found_despite_markup_and_marks(script, quote):
    assert script.quote_is_on_page(quote, script.html_to_text(PAGE))


@pytest.mark.parametrize("quote", ["a cloak worn by women", "النهام يغني في البحر"])
def test_a_changed_quote_is_not_found(script, quote):
    assert not script.quote_is_on_page(quote, script.html_to_text(PAGE))


def test_spelling_check_ignores_marks_and_letter_forms(script):
    text = script.html_to_text(PAGE)
    assert script.spelling_is_on_page(["نهام"], text)
    assert script.spelling_is_on_page(["غير موجود", "السفينه"], text)
    assert not script.spelling_is_on_page(["بشت"], text)


def test_check_reports_missing_quotes_and_spellings(script, monkeypatch):
    monkeypatch.setattr(script, "fetch", lambda url, cache: script.html_to_text(PAGE))
    evidence = [
        record("bisht", "a cloak worn by men", "https://example.com/page"),
        record("naham", "a cloak worn by women", "https://example.com/page"),
        record("ghost", "a cloak worn by men"),
    ]
    problems = script.check(GLOSSARY, evidence, None)
    assert len(problems) == 3
    assert problems[0].startswith("bisht: spelling not found")
    assert problems[1].startswith("naham: quote not found")
    assert problems[2] == "ghost: not in glossary.json"


def test_check_passes_when_everything_is_on_the_page(script, monkeypatch):
    monkeypatch.setattr(script, "fetch", lambda url, cache: script.html_to_text(PAGE))
    evidence = [record("naham", "النهام يغني", "https://example.com/page")]
    assert script.check(GLOSSARY, evidence, None) == []


def test_check_reports_a_page_that_cannot_be_opened(script, monkeypatch):
    def refuse(url, cache):
        raise urllib.error.URLError("no route")

    monkeypatch.setattr(script, "fetch", refuse)
    problems = script.check(GLOSSARY, [record("bisht", "a cloak")], None)
    assert problems == [
        "could not open https://example.com/page: <urlopen error no route>"
    ]


def test_check_reads_the_visit_evidence(script, monkeypatch):
    monkeypatch.setattr(script, "fetch", lambda url, cache: script.html_to_text(PAGE))
    with_visit = record("naham", "النهام يغني", "https://example.com/page")
    with_visit["visit_evidence"] = [
        {"source_url": "https://example.com/page", "quote": "a cloak worn by women"}
    ]
    problems = script.check(GLOSSARY, [with_visit], None)
    assert len(problems) == 1
    assert problems[0].startswith("naham: quote not found")


EVENTS = {
    "places": [
        {
            "id": "sample-place",
            "name_ar": "السفينة",
            "spelling_seen_at": "https://example.com/page",
        },
        {
            "id": "other-place",
            "name_ar": "مكان آخر",
            "spelling_seen_at": "https://example.com/page",
        },
    ],
    "events": [
        {
            "id": "sample-event",
            "name_ar": "الثريد",
            "name_ar_seen_at": "https://example.com/page",
            "link": "https://example.com/page",
            "link_ar": None,
            "editions": [
                {
                    "label": "1st edition",
                    "evidence": [
                        {
                            "source_url": "https://example.com/page",
                            "quote": "a cloak worn by men",
                        },
                        {
                            "source_url": "https://example.com/page",
                            "quote": "a cloak worn by women",
                        },
                    ],
                }
            ],
        }
    ],
}


def test_check_events_reports_missing_quotes_and_names(script, monkeypatch):
    monkeypatch.setattr(script, "fetch", lambda url, cache: script.html_to_text(PAGE))
    problems = script.check_events(EVENTS, None)
    assert problems == [
        "place other-place: Arabic name not found on https://example.com/page",
        "event sample-event, 1st edition: quote not found on "
        "https://example.com/page: a cloak worn by women",
    ]


def test_check_events_reports_a_link_that_cannot_be_opened(script, monkeypatch):
    def refuse(url, cache):
        raise urllib.error.URLError("no route")

    monkeypatch.setattr(script, "fetch", refuse)
    problems = script.check_events(EVENTS, None)
    assert problems == [
        "could not open https://example.com/page: <urlopen error no route>"
    ]
