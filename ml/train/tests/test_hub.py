"""The two repo rule: trial pushes can only ever reach the scratch repo."""

from __future__ import annotations

import ast
import json
from pathlib import Path

import pytest
import torch
from safetensors.torch import load_file

from rawi_train import hub
from rawi_train.adapters import load_adapter
from rawi_train.config import BASES, SCRATCH_REPO, WINNER_REPO

SENTINEL = "hf_sentinel-token-value"


def _identity(role, scoped=()):
    return {
        "name": "parthbtw",
        "auth": {
            "accessToken": {
                "role": role,
                "fineGrained": {
                    "scoped": [
                        {
                            "entity": {"type": kind, "name": name},
                            "permissions": list(permissions),
                        }
                        for kind, name, permissions in scoped
                    ]
                },
            }
        },
    }


WRITE = ("repo.content.read", "repo.write")


@pytest.mark.parametrize(
    ("identity", "scratch", "winner"),
    [
        (_identity("fineGrained", [("model", SCRATCH_REPO, WRITE)]), "write", "none"),
        (
            _identity("fineGrained", [("model", SCRATCH_REPO.upper(), WRITE)]),
            "write",
            "none",
        ),
        (_identity("fineGrained", [("model", WINNER_REPO, WRITE)]), "none", "write"),
        (_identity("fineGrained", [("user", "parthbtw", WRITE)]), "write", "write"),
        (
            _identity("fineGrained", [("model", SCRATCH_REPO, ("repo.content.read",))]),
            "none",
            "none",
        ),
        (_identity("write"), "write", "write"),
        (_identity("read"), "none", "none"),
        ({"name": "parthbtw"}, "unknown", "unknown"),
    ],
)
def test_token_reach_is_read_from_the_whoami_answer(identity, scratch, winner):
    assert hub.token_reach(identity, SCRATCH_REPO) == scratch
    assert hub.token_reach(identity, WINNER_REPO) == winner


class _FakeHub:
    def __init__(self, scratch, winner):
        self.reach = {SCRATCH_REPO: scratch, WINNER_REPO: winner}

    def token_reach(self, repo):
        return self.reach[repo]


def test_a_scratch_token_that_can_write_the_winner_repo_is_refused():
    with pytest.raises(hub.TokenError, match="can also write"):
        hub.check_scratch_token(_FakeHub("write", "write"))


def test_a_scratch_token_that_cannot_write_the_scratch_repo_is_refused():
    with pytest.raises(hub.TokenError, match="cannot write"):
        hub.check_scratch_token(_FakeHub("none", "none"))


def test_a_token_for_the_scratch_repo_alone_passes():
    reach = hub.check_scratch_token(_FakeHub("write", "none"))
    assert reach == {"scratch": "write", "winner": "none"}


def test_a_missing_secret_is_named_without_showing_any_value(monkeypatch):
    monkeypatch.delenv("HF_TOKEN_SCRATCH", raising=False)
    with pytest.raises(hub.TokenError, match="HF_TOKEN_SCRATCH"):
        hub.read_token("HF_TOKEN_SCRATCH")
    monkeypatch.setenv("HF_TOKEN_SCRATCH", f"  {SENTINEL}\n")
    assert hub.read_token("HF_TOKEN_SCRATCH") == SENTINEL


def test_a_scratch_push_lands_under_its_name_in_the_scratch_repo(tmp_path):
    folder = tmp_path / "export"
    (folder / "sub").mkdir(parents=True)
    (folder / "config.json").write_text("{}")
    (folder / "sub" / "weights.bin").write_bytes(b"123")
    stand_in = hub.FolderHub(tmp_path / "hub")

    pushed = hub.push_to_scratch(stand_in, folder, "trial/one", "a trial")

    assert pushed["repo"] == SCRATCH_REPO
    assert pushed["path"] == "trial/one"
    assert pushed["files"] == 2
    assert (tmp_path / "hub" / SCRATCH_REPO / "trial/one/sub/weights.bin").is_file()
    assert not (tmp_path / "hub" / WINNER_REPO).exists()
    second = hub.push_to_scratch(stand_in, folder, "trial/two", "another")
    assert second["revision"] != pushed["revision"]


def test_a_scratch_push_needs_a_folder_name(tmp_path):
    with pytest.raises(hub.PushRefusedError):
        hub.push_to_scratch(hub.FolderHub(tmp_path), tmp_path, "/", "no name")


def test_a_push_that_did_not_arrive_in_full_is_an_error(tmp_path):
    folder = tmp_path / "export"
    folder.mkdir()
    (folder / "config.json").write_text("{}")

    class LossyHub(hub.FolderHub):
        def files(self, repo, revision):
            return []

    with pytest.raises(RuntimeError, match="missing files"):
        hub.push_to_scratch(LossyHub(tmp_path / "hub"), folder, "trial", "x")


def _calls(tree: ast.AST, name: str) -> list[ast.Call]:
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name | ast.Attribute)
        and getattr(node.func, "id", getattr(node.func, "attr", None)) == name
    ]


def test_the_winner_repo_is_written_by_one_function_called_from_one_place():
    """Every upload goes through `_push`: once for scratch, once for the winner."""
    package = Path(hub.__file__).resolve().parent
    tree = ast.parse((package / "hub.py").read_text(encoding="utf-8"))
    by_function = {
        function.name: [call.args[2].id for call in _calls(function, "_push")]
        for function in tree.body
        if isinstance(function, ast.FunctionDef) and _calls(function, "_push")
    }
    assert by_function == {
        "push_to_scratch": ["SCRATCH_REPO"],
        "push_winner": ["WINNER_REPO"],
    }
    winner_callers = {}
    for path in package.glob("*.py"):
        source = path.read_text(encoding="utf-8")
        if path.name != "hub.py":
            assert "upload_folder" not in source and "_push(" not in source, path.name
        if path.name not in {"hub.py", "config.py"}:
            assert "WINNER_REPO" not in source, path.name
        for function in ast.walk(ast.parse(source)):
            if isinstance(function, ast.FunctionDef) and _calls(
                function, "push_winner"
            ):
                winner_callers[path.name] = function.name
    assert winner_callers == {"stages.py": "run_push_winner"}


def _model_folder(root: Path, extra: str = "") -> Path:
    folder = root / "export"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "config.json").write_text("{}")
    (folder / hub.WEIGHTS).write_bytes(b"weights" + extra.encode())
    return folder


_CHOSEN = {"winner": {"run": "a-run", "step": 12, "selection_score": 20.5}}


def test_the_winner_lands_at_the_root_of_the_winner_repo(tmp_path):
    stand_in = hub.FolderHub(tmp_path / "hub")
    pushed = hub.push_winner(stand_in, _model_folder(tmp_path), _CHOSEN, "a-run")

    assert pushed["repo"] == WINNER_REPO
    assert pushed["path"] == ""
    assert len(pushed["revision"]) == 40
    assert (tmp_path / "hub" / WINNER_REPO / hub.WEIGHTS).is_file()
    assert not (tmp_path / "hub" / SCRATCH_REPO).exists()


def test_a_later_winner_replaces_every_file_of_the_earlier_one(tmp_path):
    stand_in = hub.FolderHub(tmp_path / "hub")
    first = _model_folder(tmp_path / "one")
    (first / "only_in_first.json").write_text("{}")
    one = hub.push_winner(stand_in, first, _CHOSEN, "first")
    two = hub.push_winner(stand_in, _model_folder(tmp_path / "two"), _CHOSEN, "second")

    assert one["revision"] != two["revision"]
    assert stand_in.files(WINNER_REPO, two["revision"]) == sorted(
        ["config.json", hub.WEIGHTS]
    )


@pytest.mark.parametrize(
    "chosen",
    [
        {},
        {"winner": None},
        {"winner": {"run": "", "step": 3, "selection_score": 1.0}},
        {"winner": {"run": "a-run", "step": 3}},
        # Step 0 is the unchanged base model, which is never the winner.
        {"winner": {"run": "a-run", "step": 0, "selection_score": 1.0}},
    ],
)
def test_only_the_outcome_of_the_selection_rule_can_be_pushed(tmp_path, chosen):
    with pytest.raises(hub.PushRefusedError):
        hub.push_winner(
            hub.FolderHub(tmp_path / "hub"), _model_folder(tmp_path), chosen, "x"
        )
    assert not (tmp_path / "hub").exists()


def test_a_folder_that_is_not_a_whole_model_is_not_pushed_as_the_winner(tmp_path):
    folder = _model_folder(tmp_path)
    (folder / hub.WEIGHTS).unlink()
    with pytest.raises(hub.PushRefusedError, match="whole model"):
        hub.push_winner(hub.FolderHub(tmp_path / "hub"), folder, _CHOSEN, "x")


def test_the_winner_token_is_checked_and_is_not_the_scratch_token(monkeypatch):
    class Reach:
        def __init__(self, winner):
            self.winner = winner

        def token_reach(self, repo):
            return self.winner if repo == WINNER_REPO else "none"

    assert hub.check_winner_token(Reach("write")) == "write"
    with pytest.raises(hub.TokenError, match="HF_TOKEN_WINNER"):
        hub.check_winner_token(Reach("none"))
    # Without the winner token there is no way to reach the winner repo,
    # whatever other tokens are set.
    monkeypatch.setenv("HF_TOKEN_SCRATCH", SENTINEL)
    monkeypatch.setenv("HF_TOKEN", SENTINEL)
    monkeypatch.delenv("HF_TOKEN_WINNER", raising=False)
    with pytest.raises(hub.TokenError, match="HF_TOKEN_WINNER"):
        hub.winner_hub(None)


def test_the_real_hub_uploads_with_its_token_and_returns_the_commit(monkeypatch):
    import huggingface_hub

    calls = {}

    class Commit:
        oid = "a" * 40

    class FakeApi:
        def __init__(self, token=None):
            calls["token"] = token

        def upload_folder(self, **kwargs):
            calls["upload"] = kwargs
            return Commit()

        def list_repo_files(self, repo, revision=None, repo_type=None):
            calls["listed"] = (repo, revision, repo_type)
            return ["b.txt", "a.txt"]

        def whoami(self):
            return _identity("fineGrained", [("model", SCRATCH_REPO, WRITE)])

    monkeypatch.setattr(huggingface_hub, "HfApi", FakeApi)
    monkeypatch.setenv("HF_TOKEN_SCRATCH", SENTINEL)
    real = hub.scratch_hub(None)

    assert isinstance(real, hub.RealHub)
    assert calls["token"] == SENTINEL
    assert real.upload(Path("/x"), SCRATCH_REPO, "trial", "message") == "a" * 40
    assert calls["upload"]["repo_id"] == SCRATCH_REPO
    assert calls["upload"]["path_in_repo"] == "trial"
    assert calls["upload"]["repo_type"] == "model"
    assert calls["upload"]["delete_patterns"] is None
    real.upload(Path("/x"), WINNER_REPO, "", "message", replace=True)
    assert calls["upload"]["path_in_repo"] is None
    assert calls["upload"]["delete_patterns"] == ["*"]
    assert real.files(SCRATCH_REPO, "a" * 40) == ["a.txt", "b.txt"]
    assert calls["listed"] == (SCRATCH_REPO, "a" * 40, "model")
    assert hub.check_scratch_token(real) == {"scratch": "write", "winner": "none"}


def test_pushed_weights_are_in_the_precision_the_base_is_published_in(
    tiny_models, base_key, tmp_path
):
    base = BASES[base_key]
    adapter = load_adapter(base.kind, tiny_models[base_key])
    folder = tmp_path / "export"
    adapter.save(folder)
    full = load_file(str(folder / hub.WEIGHTS))
    size_before = (folder / hub.WEIGHTS).stat().st_size

    dtype = hub.SERVING_DTYPES[base.kind]
    hub.to_serving_precision(folder, dtype)

    half = load_file(str(folder / hub.WEIGHTS))
    assert set(half) == set(full)
    floats = [name for name, tensor in full.items() if tensor.is_floating_point()]
    assert floats
    assert {half[name].dtype for name in floats} == {dtype}
    for name in floats[:20]:
        assert torch.allclose(half[name].float(), full[name], atol=1e-2, rtol=1e-2)
    assert (folder / hub.WEIGHTS).stat().st_size < 0.6 * size_before
    config = json.loads((folder / "config.json").read_text())
    assert (
        config["dtype"] == {torch.bfloat16: "bfloat16", torch.float16: "float16"}[dtype]
    )

    # The half precision files load and run like any other checkpoint.
    again = load_adapter(base.kind, folder)
    assert next(again.model.parameters()).dtype == torch.float32
    assert len(again.transcribe([torch.zeros(16_000).numpy()], max_new_tokens=2)) == 1


class _OpenHub(hub.FolderHub):
    def __init__(self, root, private):
        super().__init__(root)
        self.private = private

    def is_private(self, repo):
        return self.private


@pytest.mark.parametrize(
    ("private", "words"), [(False, "is public"), (None, "not confirmed")]
)
def test_nothing_is_pushed_to_a_repo_that_is_not_known_to_be_private(
    tmp_path, private, words
):
    stand_in = _OpenHub(tmp_path / "hub", private)
    folder = _model_folder(tmp_path)
    with pytest.raises(hub.PushRefusedError, match=words):
        hub.push_to_scratch(stand_in, folder, "trial", "x")
    with pytest.raises(hub.PushRefusedError, match=words):
        hub.push_winner(stand_in, folder, _CHOSEN, "x")
    assert not (tmp_path / "hub").exists()


def test_the_real_hub_reads_privacy_with_the_read_token_when_it_must(monkeypatch):
    import huggingface_hub

    class Info:
        def __init__(self, private):
            self.private = private

    class FakeApi:
        def __init__(self, token=None):
            self.token = token

        def model_info(self, repo):
            if self.token == "write-only":
                raise PermissionError("403")
            return Info(repo != "someone/public")

    monkeypatch.setattr(huggingface_hub, "HfApi", FakeApi)
    monkeypatch.delenv("HF_TOKEN", raising=False)
    assert hub.RealHub("full").is_private(SCRATCH_REPO) is True
    assert hub.RealHub("full").is_private("someone/public") is False
    # A token that cannot read the repo's details proves nothing by itself.
    assert hub.RealHub("write-only").is_private(SCRATCH_REPO) is None
    monkeypatch.setenv("HF_TOKEN", "read")
    assert hub.RealHub("write-only").is_private(SCRATCH_REPO) is True
    assert hub.RealHub("write-only").is_private("someone/public") is False


def test_a_token_whose_reach_cannot_be_read_is_let_through_to_the_hub():
    """The Hub itself refuses a write the token is not allowed to make."""

    class Reach:
        def token_reach(self, repo):
            return "unknown"

    assert hub.check_winner_token(Reach()) == "unknown"
    assert hub.check_scratch_token(Reach()) == {
        "scratch": "unknown",
        "winner": "unknown",
    }
