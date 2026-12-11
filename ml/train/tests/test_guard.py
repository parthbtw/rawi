"""The test splits must be out of reach of all training and dev code."""

from __future__ import annotations

import ast
import dataclasses
import re
from pathlib import Path

import nbformat
import pytest

from rawi_train import data, guard
from rawi_train.config import SOURCES

PACKAGE = Path(guard.__file__).resolve().parent
NOTEBOOK = PACKAGE.parents[1] / "notebooks" / "train.ipynb"
# "test" as a word of its own inside a split name, file pattern or path.
TEST_WORD = re.compile(r"(^|[\s/_\-=\"'])test($|[\s/_\-.*\"'])", re.IGNORECASE)


def _string_constants(source: str) -> list[str]:
    tree = ast.parse(source)
    docstrings = {
        id(node.body[0].value)
        for node in ast.walk(tree)
        if isinstance(
            node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef
        )
        and node.body
        and isinstance(node.body[0], ast.Expr)
        and isinstance(node.body[0].value, ast.Constant)
    }
    return [
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and id(node) not in docstrings
    ]


def test_the_allowed_sources_are_exactly_the_two_agreed_splits():
    allowed = {
        (source.repo, source.split, source.data_files) for source in SOURCES.values()
    }
    assert allowed == {
        ("sqrk/mixat-tri", "train", "data/train-*.parquet"),
        ("UBC-NLP/Casablanca", "validation", "UAE/validation-*.parquet"),
    }
    for source in SOURCES.values():
        guard.check_source(source)
        # Every source is pinned to an exact revision.
        assert re.fullmatch(r"[0-9a-f]{40}", source.revision)


@pytest.mark.parametrize(
    ("key", "changes"),
    [
        ("mixat_train", {"split": "test"}),
        ("mixat_train", {"data_files": "data/test-*.parquet"}),
        ("mixat_train", {"data_files": "data/*.parquet", "split": "test"}),
        ("mixat_train", {"repo": "MBZUAI/MIXAT", "split": "test"}),
        ("casablanca_uae_validation", {"split": "test"}),
        ("casablanca_uae_validation", {"data_files": "UAE/test-*.parquet"}),
        ("casablanca_uae_validation", {"data_files": "UAE/*.parquet"}),
        ("casablanca_uae_validation", {"repo": "someone/other-data"}),
    ],
)
def test_a_changed_source_is_refused_before_anything_is_loaded(
    monkeypatch, key, changes
):
    import datasets

    calls = []
    monkeypatch.setattr(
        datasets, "load_dataset", lambda *args, **kwargs: calls.append((args, kwargs))
    )
    tampered = dataclasses.replace(SOURCES[key], **changes)
    with pytest.raises(guard.ForbiddenSplitError):
        guard.check_source(tampered)
    with pytest.raises(guard.ForbiddenSplitError):
        data.open_rows(tampered, streaming=True)
    assert calls == []


@pytest.mark.parametrize(
    ("repo", "split", "files"),
    [
        ("sqrk/mixat-tri", "test", "data/train-*.parquet"),
        ("SQRK/Mixat-Tri", "TEST", "data/train-*.parquet"),
        ("UBC-NLP/Casablanca", "test", "UAE/validation-*.parquet"),
        ("UBC-NLP/Casablanca", "validation", "UAE/test-*.parquet"),
        ("UBC-NLP/Casablanca", "validation", "*"),
        ("UBC-NLP/Casablanca", "validation", "**/*.parquet"),
        ("UBC-NLP/Casablanca", "validation", ""),
        ("any/dataset", "train+test", "data/train-*.parquet"),
    ],
)
def test_load_arguments_that_could_reach_a_test_split_are_refused(repo, split, files):
    with pytest.raises(guard.ForbiddenSplitError):
        guard.check_load_arguments(repo, split, files)


def test_every_real_load_names_only_the_files_of_its_allowed_split(monkeypatch):
    import datasets

    calls = []

    class Rows:
        def cast_column(self, name, feature):
            return self

    def fake_load(repo, **kwargs):
        calls.append((repo, kwargs))
        return Rows()

    monkeypatch.setattr(datasets, "load_dataset", fake_load)
    for source in SOURCES.values():
        data.open_rows(source, streaming=True)
    assert [
        (repo, kwargs["split"], kwargs["data_files"]) for repo, kwargs in calls
    ] == [
        ("sqrk/mixat-tri", "train", {"train": "data/train-*.parquet"}),
        (
            "UBC-NLP/Casablanca",
            "validation",
            {"validation": "UAE/validation-*.parquet"},
        ),
    ]
    for (_, kwargs), source in zip(calls, SOURCES.values(), strict=True):
        assert kwargs["revision"] == source.revision
        assert "test" not in str(kwargs).lower()


def test_no_training_code_names_a_test_split():
    """Outside the lock itself, no string in the package is a test split."""
    for path in sorted(PACKAGE.glob("*.py")):
        if path.name == "guard.py":
            continue
        for value in _string_constants(path.read_text(encoding="utf-8")):
            assert not TEST_WORD.search(value), f"{path.name}: {value!r}"


def test_datasets_are_only_opened_behind_the_lock():
    """`load_dataset` is called in one place, right after the guard checks."""
    callers = {}
    for path in sorted(PACKAGE.glob("*.py")):
        source = path.read_text(encoding="utf-8")
        if "load_dataset(" in source:
            callers[path.name] = source
    assert list(callers) == ["data.py"]
    body = callers["data.py"]
    assert body.count("load_dataset(") == 1
    opener = body[body.index("def open_rows(") : body.index("load_dataset(")]
    assert "guard.check_source(source)" in opener
    assert "guard.check_load_arguments(" in opener


def test_the_notebook_names_no_test_split():
    if not NOTEBOOK.is_file():
        pytest.skip("The training notebook is not in this checkout.")
    notebook = nbformat.read(NOTEBOOK, as_version=4)
    for cell in notebook.cells:
        if cell.cell_type != "code":
            continue
        assert "load_dataset" not in cell.source
        for value in _string_constants(cell.source):
            assert not TEST_WORD.search(value), value
