"""The lock that keeps the two test splits out of training.

The Mixat test split and the Casablanca Emirati test split are never used to
train, tune or choose a model. This package can only open the sources listed
in `config.SOURCES`, and each of those names the files of one allowed split.
Anything else is refused before a single file is listed or downloaded.
"""

from __future__ import annotations

from rawi_train.config import SOURCES, SourceSpec

# Lower case (repo, split) pairs that must never be opened here.
FORBIDDEN_SPLITS: frozenset[tuple[str, str]] = frozenset(
    {
        ("sqrk/mixat-tri", "test"),
        ("mbzuai/mixat", "test"),
        ("ubc-nlp/casablanca", "test"),
    }
)


class ForbiddenSplitError(RuntimeError):
    """Raised when code tries to open data that training must never see."""


def check_source(source: SourceSpec) -> None:
    """Raise unless `source` is exactly one of the allowed training sources."""
    allowed = SOURCES.get(source.key)
    if allowed is None or allowed != source:
        raise ForbiddenSplitError(
            f"{source.repo} ({source.split}) is not an allowed training source. "
            "Allowed sources are listed in rawi_train/config.py."
        )
    check_load_arguments(source.repo, source.split, source.data_files)


def check_load_arguments(repo: str, split: str, data_files: str) -> None:
    """Raise if these arguments could reach a test split."""
    split_name = split.strip().lower()
    files = data_files.strip().lower()
    if (repo.strip().lower(), split_name) in FORBIDDEN_SPLITS:
        raise ForbiddenSplitError(f"The {split} split of {repo} is scored only.")
    if "test" in split_name or "test" in files:
        raise ForbiddenSplitError(
            f"Refusing to open split {split!r} with files {data_files!r} of {repo}: "
            "training and dev code never loads a test split."
        )
    if not files or files in {"*", "**"} or files.startswith("*"):
        raise ForbiddenSplitError(
            f"The files of {repo} must name one split, got {data_files!r}."
        )
