"""Re-check evidence.json against the live source pages.

For every glossary entry this downloads the pages named in evidence.json and
confirms that each quoted passage is still on its page, and that the Arabic
spelling is still on the page where it was seen. It needs internet access, so
CI does not run it. Run it by hand after editing the glossary:

    python3 packages/glossary/scripts/check_evidence.py

Use --cache DIR to keep the downloaded pages between runs.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parents[1]
USER_AGENT = "rawi-glossary-source-check/0.1"
PAUSE_SECONDS = 1.0

_QUOTE_MARKS = {
    "\N{LEFT SINGLE QUOTATION MARK}": "'",
    "\N{RIGHT SINGLE QUOTATION MARK}": "'",
    "\N{LEFT DOUBLE QUOTATION MARK}": '"',
    "\N{RIGHT DOUBLE QUOTATION MARK}": '"',
}
# Arabic short vowels and other marks, the tatweel and the byte order mark.
_MARKS = re.compile(
    "[\N{ARABIC FATHATAN}-\N{ARABIC SUKUN}"
    "\N{ARABIC TATWEEL}\N{ARABIC LETTER SUPERSCRIPT ALEF}"
    "\N{ZERO WIDTH NO-BREAK SPACE}]"
)
_INVISIBLE_SPACES = re.compile(
    "[\N{NO-BREAK SPACE}\N{NARROW NO-BREAK SPACE}\N{THIN SPACE}"
    "\N{LEFT-TO-RIGHT MARK}\N{RIGHT-TO-LEFT MARK}\N{ZERO WIDTH SPACE}"
    "\N{ZERO WIDTH NON-JOINER}\N{ZERO WIDTH JOINER}]"
)
_LETTER_FORMS = str.maketrans(
    {
        "\N{ARABIC LETTER ALEF WITH MADDA ABOVE}": "\N{ARABIC LETTER ALEF}",
        "\N{ARABIC LETTER ALEF WITH HAMZA ABOVE}": "\N{ARABIC LETTER ALEF}",
        "\N{ARABIC LETTER ALEF WITH HAMZA BELOW}": "\N{ARABIC LETTER ALEF}",
        "\N{ARABIC LETTER TEH MARBUTA}": "\N{ARABIC LETTER HEH}",
        "\N{ARABIC LETTER ALEF MAKSURA}": "\N{ARABIC LETTER YEH}",
    }
)


def html_to_text(raw: str) -> str:
    """Strip markup from a page and return its visible text."""
    raw = re.sub(r"(?is)<(script|style|noscript|svg|head)\b.*?</\1>", " ", raw)
    raw = re.sub(r"(?s)<!--.*?-->", " ", raw)
    # Footnote markers sit in the middle of Wikipedia sentences and are not
    # part of the text.
    raw = re.sub(r'(?s)<sup[^>]*class="[^"]*reference[^"]*".*?</sup>', "", raw)
    # Neither are the edit links that Wikipedia puts after each heading.
    raw = re.sub(r'(?s)<span class="mw-editsection">.*?</span></span>', "", raw)
    raw = re.sub(r"<[^>]+>", " ", raw)
    return html.unescape(raw)


def normalise_text(text: str) -> str:
    """Make a page and a quote comparable.

    Straightens curly quotes, removes Arabic marks, collapses white space and
    removes the spaces that stripped markup leaves around punctuation.
    """
    for mark, plain in _QUOTE_MARKS.items():
        text = text.replace(mark, plain)
    text = _INVISIBLE_SPACES.sub(" ", text)
    text = _MARKS.sub("", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r" ([,.;:)])", r"\1", text)
    text = re.sub(r"\( ", "(", text)
    return text.strip()


def normalise_spelling(text: str) -> str:
    """Normalise further for spelling checks: one form per Arabic letter."""
    return normalise_text(text).translate(_LETTER_FORMS)


def quote_is_on_page(quote: str, page_text: str) -> bool:
    return normalise_text(quote) in normalise_text(page_text)


def spelling_is_on_page(spellings: list[str], page_text: str) -> bool:
    page = normalise_spelling(page_text)
    return any(normalise_spelling(spelling) in page for spelling in spellings)


def fetch(url: str, cache_dir: Path | None) -> str:
    """Download a page and return its text. Uses the cache when it has it."""
    cached = None
    if cache_dir is not None:
        name = hashlib.sha256(url.encode("utf-8")).hexdigest()[:20] + ".html"
        cached = cache_dir / name
        if cached.exists():
            return html_to_text(cached.read_text(encoding="utf-8"))
    # The glossary stores readable URLs, so Arabic letters need escaping.
    safe_url = urllib.request.quote(url, safe=":/?&=%#()',~+!*@$;")
    request = urllib.request.Request(safe_url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=40) as response:
        raw = response.read().decode("utf-8", errors="replace")
    time.sleep(PAUSE_SECONDS)
    if cached is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)
        cached.write_text(raw, encoding="utf-8")
    return html_to_text(raw)


def check(glossary: dict, evidence: list[dict], cache_dir: Path | None) -> list[str]:
    """Return one line per problem found. An empty list means all is well."""
    terms = {entry["id"]: entry for entry in glossary["terms"]}
    pages: dict[str, str | None] = {}
    problems: list[str] = []

    def page(url: str) -> str | None:
        if url not in pages:
            try:
                pages[url] = fetch(url, cache_dir)
            except (urllib.error.URLError, TimeoutError, OSError) as error:
                pages[url] = None
                problems.append(f"could not open {url}: {error}")
        return pages[url]

    for record in evidence:
        entry = terms.get(record["id"])
        if entry is None:
            problems.append(f"{record['id']}: not in glossary.json")
            continue
        passages = [*record["quotes"], *record["connection_evidence"]]
        for passage in passages:
            text = page(passage["source_url"])
            if text is not None and not quote_is_on_page(passage["quote"], text):
                problems.append(
                    f"{record['id']}: quote not found on "
                    f"{passage['source_url']}: {passage['quote'][:60]}"
                )
        seen_at = record["spelling_seen_at"]
        if seen_at:
            text = page(seen_at)
            spellings = [entry["term"], *entry["variants"]]
            if text is not None and not spelling_is_on_page(spellings, text):
                problems.append(f"{record['id']}: spelling not found on {seen_at}")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--cache", type=Path, help="folder for downloaded pages")
    parser.add_argument("--only", nargs="*", help="check only these entry ids")
    args = parser.parse_args(argv)

    glossary = json.loads((PACKAGE_DIR / "glossary.json").read_text(encoding="utf-8"))
    evidence = json.loads((PACKAGE_DIR / "evidence.json").read_text(encoding="utf-8"))
    if args.only:
        evidence = [record for record in evidence if record["id"] in args.only]
    problems = check(glossary, evidence, args.cache)
    for problem in problems:
        print(problem)
    print(f"{len(evidence)} entries checked, {len(problems)} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
