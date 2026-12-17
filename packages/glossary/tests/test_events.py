"""Checks on events.json and on the place and events of every glossary entry."""

import copy
import datetime as dt
import importlib.util
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

import pytest
from jsonschema import Draft202012Validator

PACKAGE_DIR = Path(__file__).resolve().parents[1]

MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

# Who publishes a page, by host. The evidence must come from these hosts,
# because check_evidence.py can re-read them without a browser.
PUBLISHERS = {
    "www.mediaoffice.abudhabi": "Abu Dhabi Media Office",
    "visitabudhabi.ae": "Visit Abu Dhabi",
}

# Editions before this day are left out, so that the months show how the
# events are held now.
FIRST_DAY = dt.date(2024, 1, 1)


def load(name: str):
    return json.loads((PACKAGE_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def events_file() -> dict:
    return load("events.json")


@pytest.fixture(scope="module")
def places(events_file) -> dict[str, dict]:
    return {place["id"]: place for place in events_file["places"]}


@pytest.fixture(scope="module")
def events(events_file) -> dict[str, dict]:
    return {event["id"]: event for event in events_file["events"]}


@pytest.fixture(scope="module")
def terms() -> dict[str, dict]:
    return {entry["id"]: entry for entry in load("glossary.json")["terms"]}


@pytest.fixture(scope="module")
def evidence() -> dict[str, dict]:
    return {record["id"]: record for record in load("evidence.json")}


@pytest.fixture(scope="module")
def validator() -> Draft202012Validator:
    schema = load("events.schema.json")
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


@pytest.fixture(scope="module")
def check_evidence():
    path = PACKAGE_DIR / "scripts" / "check_evidence.py"
    spec = importlib.util.spec_from_file_location("check_evidence", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def months_covered(start: str, end: str) -> set[int]:
    """Every month from the month of start to the month of end."""
    first, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    year, month = first.year, first.month
    covered = set()
    while (year, month) <= (last.year, last.month):
        covered.add(month)
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return covered


def season_order(months: set[int]) -> list[int]:
    """Calendar order, starting after the longest stretch of uncovered months."""
    ordered = sorted(months)
    if len(ordered) == 12:
        return ordered
    longest, start = -1, ordered[0]
    for index, month in enumerate(ordered):
        following = ordered[(index + 1) % len(ordered)]
        gap = (following - month - 1) % 12
        if gap > longest:
            longest, start = gap, following
    index = ordered.index(start)
    return ordered[index:] + ordered[:index]


def names_it(thing: dict, text: str, check_evidence) -> bool:
    """True when text names the place or event in English or in Arabic."""
    lowered = text.lower()
    english = any(name.lower() in lowered for name in thing["names_en"])
    return english or check_evidence.spelling_is_on_page([thing["name_ar"]], text)


def event_pages(event: dict) -> set[str]:
    return {
        event["link"],
        event["link_ar"],
        *(
            passage["source_url"]
            for edition in event["editions"]
            for passage in edition["evidence"]
        ),
    }


def all_passages(record: dict) -> list[dict]:
    return [
        *record["quotes"],
        *record["connection_evidence"],
        *record["visit_evidence"],
    ]


# The rules for the helpers above, on small made up cases.


@pytest.mark.parametrize(
    ("start", "end", "expected"),
    [
        ("2026-07-14", "2026-07-23", {7}),
        ("2026-12-11", "2027-01-02", {12, 1}),
        ("2026-10-30", "2026-11-15", {10, 11}),
        ("2025-05-16", "2025-08-01", {5, 6, 7, 8}),
    ],
)
def test_months_covered(start, end, expected):
    assert months_covered(start, end) == expected


@pytest.mark.parametrize(
    ("months", "expected"),
    [
        ({7}, [7]),
        ({1, 12}, [12, 1]),
        ({11, 12}, [11, 12]),
        ({4, 5, 6, 10, 11}, [4, 5, 6, 10, 11]),
        ({1, 2, 11}, [11, 1, 2]),
    ],
)
def test_season_order(months, expected):
    assert season_order(months) == expected


# events.json


def test_events_file_matches_the_schema(validator, events_file):
    errors = [
        f"{'/'.join(str(part) for part in error.absolute_path)}: {error.message}"
        for error in validator.iter_errors(events_file)
    ]
    assert errors == []


def test_schema_rejects_an_edition_without_evidence(validator, events_file):
    broken = copy.deepcopy(events_file)
    broken["events"][0]["editions"][0]["evidence"] = []
    assert not validator.is_valid(broken)


def test_schema_rejects_a_month_out_of_range(validator, events_file):
    broken = copy.deepcopy(events_file)
    broken["events"][0]["months"] = [13]
    assert not validator.is_valid(broken)


def test_schema_rejects_an_unknown_source(validator, events_file):
    broken = copy.deepcopy(events_file)
    broken["events"][0]["source"] = "A blog"
    assert not validator.is_valid(broken)


def test_ids_are_unique(events_file):
    for kind in ("places", "events"):
        ids = [item["id"] for item in events_file[kind]]
        assert sorted(set(ids)) == sorted(ids), kind


def test_every_event_is_at_a_known_place(events, places):
    unknown = [event["id"] for event in events.values() if event["place"] not in places]
    assert unknown == []


def test_glossary_ids_point_both_ways(events, places, terms):
    # A place or event with its own glossary entry is the one that entry
    # points to.
    wrong = []
    for place in places.values():
        entry = terms.get(place["glossary_id"]) if place["glossary_id"] else None
        if place["glossary_id"] and (entry is None or entry["place"] != place["id"]):
            wrong.append(place["id"])
    for event in events.values():
        entry = terms.get(event["glossary_id"]) if event["glossary_id"] else None
        if event["glossary_id"] and (
            entry is None or entry["events"][:1] != [event["id"]]
        ):
            wrong.append(event["id"])
    assert wrong == []


def test_editions_are_recent_newest_first_and_in_order(events):
    wrong = []
    for event in events.values():
        starts = [edition["start"] for edition in event["editions"]]
        if starts != sorted(starts, reverse=True):
            wrong.append((event["id"], "not newest first"))
        for edition in event["editions"]:
            start = dt.date.fromisoformat(edition["start"])
            end = dt.date.fromisoformat(edition["end"])
            if start < FIRST_DAY or end < start:
                wrong.append((event["id"], edition["label"]))
            if edition["dates_cover"] == "day" and start != end:
                wrong.append((event["id"], edition["label"], "one day"))
    assert wrong == []


def test_months_are_the_months_the_editions_cover(events):
    wrong = []
    for event in events.values():
        covered = set()
        for edition in event["editions"]:
            covered |= months_covered(edition["start"], edition["end"])
        if event["months"] != season_order(covered):
            wrong.append((event["id"], event["months"], season_order(covered)))
    assert wrong == []


def test_every_edition_is_backed_by_its_passages(events, places, check_evidence):
    # The passages of an edition must name the event, name its place apart
    # from the event's own name, and give the month and year of the first and
    # the last day.
    wrong = []
    for event in events.values():
        place = places[event["place"]]
        for edition in event["editions"]:
            text = " | ".join(passage["quote"] for passage in edition["evidence"])
            label = (event["id"], edition["label"])
            if not names_it(event, text, check_evidence):
                wrong.append((*label, "event not named"))
            without_event = text.lower()
            for name in sorted(event["names_en"], key=len, reverse=True):
                without_event = without_event.replace(name.lower(), " ")
            if not names_it(place, without_event, check_evidence):
                wrong.append((*label, "place not named"))
            for day in (edition["start"], edition["end"]):
                date = dt.date.fromisoformat(day)
                if MONTH_NAMES[date.month - 1] not in text:
                    wrong.append((*label, f"month of {day} not quoted"))
                if str(date.year) not in text:
                    wrong.append((*label, f"year of {day} not quoted"))
    assert wrong == []


def test_an_event_held_in_several_places_is_named_with_its_place(events, places):
    # When the editions cover only the stages held at the event's place, the
    # months are that place's months, not the whole event's. Screens then show
    # the event with its place, built from names that were seen on pages, so
    # that a reader does not take the months for the whole event.
    in_ar = "\N{ARABIC LETTER FEH}\N{ARABIC LETTER YEH}"
    wrong = []
    for event in events.values():
        place = places[event["place"]]
        editions = event["editions"]
        in_stages = any(edition["dates_cover"] == "stage" for edition in editions)
        expected = {
            "en": f"{event['names_en'][0]} in {place['names_en'][0]}",
            "ar": f"{event['name_ar']} {in_ar} {place['name_ar']}",
        }
        if in_stages and event.get("name_with_place") != expected:
            wrong.append((event["id"], "needs its place in its shown name"))
        if not in_stages and "name_with_place" in event:
            wrong.append((event["id"], "is held at one place"))
    assert wrong == []


def test_schema_rejects_a_name_with_place_without_arabic(validator, events_file):
    broken = copy.deepcopy(events_file)
    broken["events"][0]["name_with_place"] = {"en": "Somewhere"}
    assert not validator.is_valid(broken)


def day_is_quoted(date: dt.date, quote: str, window: int = 20) -> bool:
    # True when the day of the month stands as a number of its own within
    # `window` characters of the month's name, as in "from 14 to 23 July" or
    # "December 11, 2026".
    day = re.compile(rf"(?<!\d)0?{date.day}(?!\d)")
    for month in re.finditer(MONTH_NAMES[date.month - 1], quote):
        before = quote[max(0, month.start() - window) : month.start()]
        after = quote[month.end() : month.end() + window]
        if day.search(before) or day.search(after):
            return True
    return False


@pytest.mark.parametrize(
    ("date", "quote", "expected"),
    [
        (dt.date(2026, 7, 14), "held from 14 to 23 July 2026 in Liwa", True),
        (dt.date(2026, 7, 23), "held from 14 to 23 July 2026 in Liwa", True),
        (dt.date(2026, 7, 16), "held from 14 to 23 July 2026 in Liwa", False),
        (dt.date(2026, 12, 11), "from December 11, 2026, to January 2", True),
        (dt.date(2026, 7, 2), "the 22nd edition, held in July 2026", False),
        (dt.date(2026, 7, 20), "held in July 2026", False),
        # Ordinals still count as days, because "from 3rd to 10th December"
        # is a real way to write them. An edition number counts only when it
        # stands far enough from the month: "the 22nd edition in July" would
        # read as 22 July, so a passage like that must not back a 22nd day.
        (
            dt.date(2026, 7, 22),
            "the 22nd edition opens today, and in July it moves",
            False,
        ),
        (dt.date(2026, 12, 3), "from 3rd to 10th December 2026", True),
    ],
)
def test_day_is_quoted(date, quote, expected):
    assert day_is_quoted(date, quote) is expected


def test_every_edition_quotes_its_first_and_last_day(events):
    # A screen may show the dates, so the day of the first and the last day
    # must be quoted next to its month as well.
    wrong = []
    for event in events.values():
        for edition in event["editions"]:
            for day in (edition["start"], edition["end"]):
                date = dt.date.fromisoformat(day)
                quotes = [passage["quote"] for passage in edition["evidence"]]
                if not any(day_is_quoted(date, quote) for quote in quotes):
                    wrong.append((event["id"], edition["label"], day))
    assert wrong == []


def test_links_match_their_source(events):
    wrong = []
    for event in events.values():
        link = urlparse(event["link"])
        if PUBLISHERS.get(link.netloc) != event["source"]:
            wrong.append((event["id"], "source"))
        if not link.path.startswith("/en/"):
            wrong.append((event["id"], "link is not the English page"))
        if event["link_ar"] is not None:
            arabic = urlparse(event["link_ar"])
            if (arabic.netloc, arabic.path) != (link.netloc, "/ar/" + link.path[4:]):
                wrong.append((event["id"], "link_ar is not the Arabic twin"))
    assert wrong == []


def test_evidence_comes_from_official_pages(events):
    hosts = {
        urlparse(passage["source_url"]).netloc
        for event in events.values()
        for edition in event["editions"]
        for passage in edition["evidence"]
    }
    assert hosts <= set(PUBLISHERS)


def test_arabic_names_were_seen_on_arabic_pages(events, places):
    pages = [place["spelling_seen_at"] for place in places.values()] + [
        event["name_ar_seen_at"] for event in events.values()
    ]
    not_arabic = [url for url in pages if "/ar/" not in url and "//ar." not in url]
    assert not_arabic == []


# The place and events of every glossary entry


def test_every_entry_points_to_known_places_and_events(terms, places, events):
    unknown = [
        entry["id"]
        for entry in terms.values()
        if (entry["place"] is not None and entry["place"] not in places)
        or any(event_id not in events for event_id in entry["events"])
    ]
    assert unknown == []


def test_every_evidence_record_has_visit_evidence(evidence):
    missing = [
        record["id"]
        for record in evidence.values()
        if not isinstance(record.get("visit_evidence"), list)
        or any(
            not passage["quote"].strip()
            or not passage["source_url"].startswith("https://")
            for passage in record["visit_evidence"]
        )
    ]
    assert missing == []


def test_every_event_of_an_entry_is_backed_by_a_quote(
    terms, events, evidence, check_evidence
):
    # One of the entry's passages names the event or comes from one of the
    # event's pages, unless the entry is the event itself.
    unbacked = []
    for entry in terms.values():
        passages = all_passages(evidence[entry["id"]])
        for event_id in entry["events"]:
            event = events[event_id]
            if event["glossary_id"] == entry["id"]:
                continue
            pages = event_pages(event)
            if not any(
                names_it(event, passage["quote"], check_evidence)
                or passage["source_url"] in pages
                for passage in passages
            ):
                unbacked.append((entry["id"], event_id))
    assert unbacked == []


def test_every_place_of_an_entry_is_backed(
    terms, places, events, evidence, check_evidence
):
    # One of the entry's passages names the place, or one of its events is
    # held there, unless the entry is the place itself.
    unbacked = []
    for entry in terms.values():
        if entry["place"] is None:
            continue
        place = places[entry["place"]]
        if place["glossary_id"] == entry["id"]:
            continue
        held_there = any(
            events[event_id]["place"] == place["id"] for event_id in entry["events"]
        )
        named = any(
            names_it(place, passage["quote"], check_evidence)
            for passage in all_passages(evidence[entry["id"]])
        )
        if not (held_there or named):
            unbacked.append((entry["id"], place["id"]))
    assert unbacked == []


def test_every_category_has_a_time_of_year_to_come_back(terms):
    # The Word passport groups words by category. Every group needs words
    # that point to a recurring event, and so to a time of year.
    schema = load("glossary.schema.json")
    categories = schema["$defs"]["term"]["properties"]["category"]["enum"]
    counts = Counter(entry["category"] for entry in terms.values() if entry["events"])
    thin = [category for category in categories if counts[category] < 3]
    assert thin == []
