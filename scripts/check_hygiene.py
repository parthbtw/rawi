"""Repo hygiene check run by CI on every pull request.

Fails when a changed file or a commit message in the pull request contains:

- an em dash (the long dash, U+2014), or
- an AI attribution line, such as an AI co-author trailer or a
  "generated with" signature naming an AI tool.

Usage:
    python scripts/check_hygiene.py --base <git ref>   # files and commits since base
    python scripts/check_hygiene.py --all              # every tracked file
    python scripts/check_hygiene.py path [path ...]    # specific files

The patterns are assembled from fragments so this file passes its own check.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

EM_DASH = chr(0x2014)
ROBOT_EMOJI = chr(0x1F916)

# Lock files are machine written and can run to thousands of lines.
SKIPPED_NAMES = {"pnpm-lock.yaml", "package-lock.json", "uv.lock"}

_AI_TOOLS = r"(?:claude|anthropic|chatgpt|copilot|cursor|codex|devin)"
_AI_VENDORS = r"(?:claude|anthropic|chatgpt|openai|copilot|cursor|codex|devin|gemini)"
_VERBS = r"(?:generated|written|created|built|made|authored|coded|assisted)"

ATTRIBUTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "AI co-author trailer",
        re.compile(r"co-authored" + r"-by\s*:.*" + _AI_VENDORS, re.IGNORECASE),
    ),
    (
        "AI trailer",
        re.compile(
            r"^\s*(?:assisted" + r"-by|claude" + r"-session|claude" + r"-workflow)\s*:",
            re.IGNORECASE,
        ),
    ),
    (
        "AI signature",
        re.compile(
            _VERBS
            + r"\s+(?:with|by|using)\s+(?:the\s+)?\W{0,3}(?:"
            + _AI_TOOLS
            + r"|an?\s+ai\b|ai\b|an?\s+llm\b)",
            re.IGNORECASE,
        ),
    ),
    ("AI session link", re.compile(r"claude\.ai" + r"/code", re.IGNORECASE)),
    ("AI author address", re.compile(r"noreply@" + r"anthropic\.com", re.IGNORECASE)),
    ("robot emoji", re.compile(ROBOT_EMOJI)),
)


@dataclass(frozen=True)
class Finding:
    source: str
    line: int
    reason: str

    def __str__(self) -> str:
        return f"{self.source}:{self.line}: {self.reason}"


def check_text(text: str, source: str) -> list[Finding]:
    """Return every hygiene problem in `text`, one finding per line and rule."""
    findings: list[Finding] = []
    for number, line in enumerate(text.splitlines(), start=1):
        if EM_DASH in line:
            findings.append(Finding(source, number, "em dash"))
        for reason, pattern in ATTRIBUTION_PATTERNS:
            if pattern.search(line):
                findings.append(Finding(source, number, reason))
    return findings


def check_file(path: Path) -> list[Finding]:
    """Check one file. Lock files, binary files and missing files are skipped."""
    if path.name in SKIPPED_NAMES or not path.is_file():
        return []
    data = path.read_bytes()
    if b"\0" in data:
        return []
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return []
    return check_text(text, str(path))


def _git(*args: str) -> str:
    result = subprocess.run(
        ["git", *args], check=True, capture_output=True, text=True, encoding="utf-8"
    )
    return result.stdout


def changed_files(base: str) -> list[Path]:
    merge_base = _git("merge-base", base, "HEAD").strip()
    output = _git("diff", "--name-only", "--diff-filter=ACMR", "-z", merge_base, "HEAD")
    return [Path(name) for name in output.split("\0") if name]


def tracked_files() -> list[Path]:
    return [Path(name) for name in _git("ls-files", "-z").split("\0") if name]


def check_commit_messages(base: str) -> list[Finding]:
    merge_base = _git("merge-base", base, "HEAD").strip()
    output = _git("log", "--format=%H%x00%B%x01", f"{merge_base}..HEAD")
    findings: list[Finding] = []
    for record in output.split("\x01"):
        if not record.strip():
            continue
        commit, _, message = record.strip().partition("\0")
        findings.extend(check_text(message, f"commit {commit[:10]}"))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("paths", nargs="*", type=Path, help="files to check")
    parser.add_argument("--base", help="check files and commits changed since this ref")
    parser.add_argument("--all", action="store_true", help="check every tracked file")
    args = parser.parse_args(argv)

    findings: list[Finding] = []
    paths: list[Path] = list(args.paths)
    if args.all:
        paths.extend(tracked_files())
    if args.base:
        paths.extend(changed_files(args.base))
        findings.extend(check_commit_messages(args.base))
    if not paths and not args.base:
        parser.error("give --base, --all or at least one path")

    for path in sorted(set(paths)):
        findings.extend(check_file(path))

    if findings:
        print("Hygiene check failed:")
        for finding in findings:
            print(f"  {finding}")
        print(f"{len(findings)} problem(s). Remove them and push again.")
        return 1
    print(f"Hygiene check passed ({len(set(paths))} file(s) checked).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
