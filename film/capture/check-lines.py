"""Checks the lines of a Listen take against what was said.

    cd eval && uv run python ../film/capture/check-lines.py <take.json>
        --said "<the words that were spoken, from the dataset's transcript>"

The Arabic lines the app showed are joined and compared word by word with
the spoken words, after the project's own normaliser (the one the benchmark
uses). Every English line is checked for a dash. Prints one JSON record and
ends with status 1 if a word differs or a dash is found.

The spoken words come from the dataset's transcript and are passed on the
command line: they are not kept in this repository.
"""

import argparse
import difflib
import json
import sys
from pathlib import Path

from rawi_eval.normalise import normalise

DASHES = {
    "\N{EM DASH}": "em dash",
    "\N{EN DASH}": "en dash",
    "\N{HORIZONTAL BAR}": "horizontal bar",
    "\N{FIGURE DASH}": "figure dash",
    "\N{TWO-EM DASH}": "two-em dash",
}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("take")
    parser.add_argument("--said", required=True)
    options = parser.parse_args()

    take = json.loads(Path(options.take).read_text(encoding="utf-8"))
    lines = (take.get("screen_at_end_of_hold") or {}).get("lines") or []
    shown = normalise(" ".join(line.get("arabic") or "" for line in lines)).split()
    said = normalise(options.said).split()

    differences = []
    matcher = difflib.SequenceMatcher(a=said, b=shown, autojunk=False)
    for tag, a0, a1, b0, b1 in matcher.get_opcodes():
        if tag != "equal":
            differences.append(
                {"said": " ".join(said[a0:a1]), "shown": " ".join(shown[b0:b1])}
            )

    dashes = []
    for line in lines:
        english = line.get("english") or ""
        found = sorted({name for mark, name in DASHES.items() if mark in english})
        if found:
            dashes.append(
                {"line": line.get("line"), "english": english, "holds": found}
            )
    missing = [
        line.get("line") for line in lines if not (line.get("english") or "").strip()
    ]

    record = {
        "take": take.get("id"),
        "arabic_lines": len(lines),
        "words_said": len(said),
        "words_shown": len(shown),
        "arabic_matches_what_was_said": not differences,
        "differences": differences,
        "english_lines_with_a_dash": dashes,
        "lines_without_english": missing,
        "how": "Words compared after the project's normaliser (eval/rawi_eval).",
    }
    json.dump(record, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    if differences or dashes or missing or not lines:
        sys.exit(1)


if __name__ == "__main__":
    main()
