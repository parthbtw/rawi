import json
import shutil

import pytest

from rawi_bakeoff.cli import main
from rawi_bakeoff.config import DEFAULT_BENCHMARK_MD
from rawi_bakeoff.report import END_MARKER, START_MARKER

EVERYDAY = "\N{ARABIC LETTER TEH}\N{ARABIC LETTER MEEM}\N{ARABIC LETTER REH}"
REVISION = "0123456789abcdef0123456789abcdef01234567"


def _glossary(tmp_path):
    """One distinctive craft word and one everyday word, both in the sample."""
    path = tmp_path / "glossary.json"
    terms = [
        {"id": "sadu", "term": "سدو", "variants": [], "distinctive": True},
        {"id": "tamr", "term": EVERYDAY, "variants": [], "distinctive": False},
    ]
    path.write_text(json.dumps({"version": 1, "terms": terms}), encoding="utf-8")
    return path


def test_run_then_report_writes_the_table_into_benchmark_md(tmp_path, capsys):
    results = tmp_path / "results"
    glossary = _glossary(tmp_path)
    common = ["--results-dir", str(results), "--glossary", str(glossary)]
    assert (
        main(["run", *common, "--models", "fake", "--datasets", "sample", "--strict"])
        == 0
    )
    output = capsys.readouterr().out
    assert "Fake model (dry run) on Built-in sample (dry run): scored" in output

    assert "Scores are under metric version 3." in output

    benchmark = tmp_path / "benchmark.md"
    shutil.copyfile(DEFAULT_BENCHMARK_MD, benchmark)
    published = benchmark.read_text(encoding="utf-8")
    assert main(["report", *common, "--benchmark-md", str(benchmark)]) == 0
    # The everyday word is in the references too, and is not counted.
    # The sample has no standalone "and", so the joined and the plain WER
    # are the same number, and both are shown.
    row = (
        "| Fake model (dry run) | Built-in sample (dry run) "
        "| 16.7 | 16.7 | 9.1 | 1 of 1 |"
    )
    printed = capsys.readouterr().out
    assert row in printed
    assert "Metric version 3." in printed
    written = benchmark.read_text(encoding="utf-8")
    assert row in written
    assert row in (results / "benchmark_results.v3.md").read_text(encoding="utf-8")
    scores = json.loads((results / "sample" / "fake" / "scores.v3.json").read_text())
    assert scores["glossary_terms"] == 2
    assert scores["heritage"]["terms_counted"] == 1

    # The published table of the original bake-off was not touched, and no
    # file of the original metric version was written.
    def original(text):
        return text.split(START_MARKER)[1].split(END_MARKER)[0]

    assert original(written) == original(published)
    assert not (results / "benchmark_results.md").exists()
    assert not (results / "sample" / "fake" / "scores.json").exists()


def test_the_original_metric_version_can_still_be_asked_for(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(_glossary(tmp_path))]
    version = ["--metric-version", "1"]
    run = ["run", *common, "--models", "fake", "--datasets", "sample"]
    assert main([*run, *version]) == 0
    assert main(["report", *common, *version]) == 0
    output = capsys.readouterr().out
    assert "Metric version 1. The original bake-off metric." in output
    # Under the original rules the everyday word counts: two terms, both kept.
    assert "| 16.7 | 9.1 | 100.0 | 6 | 2 |" in output
    assert (results / "sample" / "fake" / "scores.json").exists()
    assert not (results / "sample" / "fake" / "scores.v2.json").exists()


def test_quick_look_prints_the_pairs_and_leaves_them_out_of_the_table(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(tmp_path / "none.json")]
    code = main(
        [
            "quick-look",
            *common,
            "--model",
            "fake",
            "--dataset",
            "sample",
            "--clips",
            "2",
        ]
    )
    assert code == 0
    output = capsys.readouterr().out
    assert "No glossary at" in output
    assert "reference: من وين يايب هالناقة" in output
    assert "sample-00002" not in output

    assert main(["report", *common]) == 0
    assert "| No results yet |" in capsys.readouterr().out
    assert main(["report", *common, "--include-partial", "--quiet"]) == 0
    assert "Results table for metric version 3 saved to" in capsys.readouterr().out
    table = (results / "benchmark_results.v3.md").read_text(encoding="utf-8")
    assert "only the first 2 clips were run" in table


def test_an_unknown_model_is_reported_plainly(tmp_path, capsys):
    code = main(["run", "--results-dir", str(tmp_path), "--models", "whisper-huge"])
    assert code == 2
    assert "Error: unknown model: whisper-huge" in capsys.readouterr().out


def test_strict_turns_a_skipped_model_into_a_failing_exit(
    tmp_path, monkeypatch, capsys
):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    arguments = ["run", "--results-dir", str(tmp_path), "--datasets", "sample"]
    arguments += ["--models", "openai-gpt-transcribe"]
    assert main(arguments) == 0
    assert "skipped, key missing" in capsys.readouterr().out
    assert main([*arguments, "--strict"]) == 1


def _checkpoint(revision=REVISION, kind="fake"):
    arguments = ["--checkpoint-repo", "parthbtw/rawi-asr"]
    arguments += ["--checkpoint-revision", revision, "--checkpoint-kind", kind]
    return arguments


def test_a_checkpoint_is_scored_under_a_key_with_its_revision(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(_glossary(tmp_path))]
    run = ["run", *common, "--datasets", "sample", "--strict"]
    assert main([*run, "--models", "fake"]) == 0
    capsys.readouterr()

    label = ["--checkpoint-label", "Rawi"]
    assert main([*run, *_checkpoint(), *label]) == 0
    output = capsys.readouterr().out
    # Naming a checkpoint runs the checkpoint alone, and it is really run.
    assert "== Rawi (revision 0123456789ab, dry run) ==" in output
    assert "== Fake model (dry run) ==" not in output
    assert "0 clips saved, running the rest" in output
    assert (
        "Rawi (revision 0123456789ab, dry run) on Built-in sample (dry run): scored"
        in output
    )

    folder = results / "sample" / "ft--parthbtw--rawi-asr--0123456789ab--dry-run"
    identity = json.loads((folder / "run.json").read_text(encoding="utf-8"))
    assert identity["revision"] == REVISION
    lines = (folder / "transcripts.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 6
    assert json.loads(lines[0])["revision"] == REVISION

    # The report finds the checkpoint from its identity file and lists it
    # next to the baseline, under one metric version.
    assert main(["report", *common]) == 0
    table = capsys.readouterr().out
    assert (
        "| Rawi (revision 0123456789ab, dry run) | Built-in sample (dry run) |" in table
    )
    assert "| Fake model (dry run) | Built-in sample (dry run) |" in table
    assert "Skipping" not in table


@pytest.mark.parametrize(
    ("arguments", "said"),
    [
        (_checkpoint(revision="main"), "must be the full 40 character commit ID"),
        (_checkpoint(revision=REVISION[:12]), "must be the full 40 character"),
        (
            _checkpoint()[:4],
            "needs all three of --checkpoint-repo, --checkpoint-revision and "
            "--checkpoint-kind. Missing: --checkpoint-kind (the line "
            "CHECKPOINT_KIND in the notebook)",
        ),
        (
            _checkpoint(revision=""),
            "Missing: --checkpoint-revision (the line CHECKPOINT_REVISION in "
            "the notebook)",
        ),
        (
            ["--checkpoint-revision", "  ", "--checkpoint-kind", "fake"],
            "Missing: --checkpoint-repo (the line CHECKPOINT_REPO in the "
            "notebook), --checkpoint-revision (the line CHECKPOINT_REVISION in "
            "the notebook)",
        ),
        (
            ["--checkpoint-repo", "", *_checkpoint()[2:]],
            "Missing: --checkpoint-repo (the line CHECKPOINT_REPO in the notebook)",
        ),
        (["--checkpoint-label", "Rawi"], "--checkpoint-label needs"),
    ],
)
def test_a_checkpoint_without_an_exact_revision_is_refused(
    tmp_path, capsys, arguments, said
):
    run = ["run", "--results-dir", str(tmp_path / "results"), "--datasets", "sample"]
    assert main([*run, *arguments]) == 2
    assert said in capsys.readouterr().out
    assert not (tmp_path / "results").exists()


def test_report_refuses_a_folder_that_names_another_model(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(_glossary(tmp_path))]
    assert main(["run", *common, "--models", "fake", "--datasets", "sample"]) == 0
    identity = results / "sample" / "fake" / "run.json"
    changed = {**json.loads(identity.read_text(encoding="utf-8")), "model_id": "other"}
    identity.write_text(json.dumps(changed), encoding="utf-8")
    capsys.readouterr()
    assert main(["report", *common]) == 1
    assert "REFUSED sample/fake" in capsys.readouterr().out


def test_report_publishes_nothing_from_a_refused_folder(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(_glossary(tmp_path))]
    assert main(["run", *common, "--models", "fake", "--datasets", "sample"]) == 0
    # The run left a score file. It must not survive the folder being refused.
    assert (results / "sample" / "fake" / "scores.v3.json").is_file()
    benchmark = tmp_path / "benchmark.md"
    markers = ("<!-- results-v3:start -->", "<!-- results-v3:end -->")
    before = f"# Benchmark\n\n{markers[0]}\n\nold table\n\n{markers[1]}\n"
    benchmark.write_text(before, encoding="utf-8")
    identity = results / "sample" / "fake" / "run.json"
    changed = {**json.loads(identity.read_text(encoding="utf-8")), "model_id": "other"}
    identity.write_text(json.dumps(changed), encoding="utf-8")
    capsys.readouterr()

    assert main(["report", *common, "--benchmark-md", str(benchmark)]) == 1

    output = capsys.readouterr().out
    assert "REFUSED sample/fake" in output
    assert "1 run folder(s) were refused and are left out of the table" in output
    assert f"Nothing was written into {benchmark}" in output
    # No row in the table that was printed or saved, and the doc is untouched.
    assert "No results yet" in output
    saved = (results / "benchmark_results.v3.md").read_text(encoding="utf-8")
    assert "No results yet" in saved
    assert benchmark.read_text(encoding="utf-8") == before


def test_report_never_replaces_the_published_version_1_table(tmp_path, capsys):
    results = tmp_path / "results"
    common = ["--results-dir", str(results), "--glossary", str(_glossary(tmp_path))]
    version = ["--metric-version", "1"]
    run = ["run", *common, "--models", "fake", "--datasets", "sample"]
    assert main([*run, *version]) == 0
    benchmark = tmp_path / "benchmark.md"
    shutil.copyfile(DEFAULT_BENCHMARK_MD, benchmark)
    published = benchmark.read_bytes()
    capsys.readouterr()

    assert main(["report", *common, *version, "--benchmark-md", str(benchmark)]) == 2

    output = capsys.readouterr().out
    assert "is not replaced by a report" in output
    assert "benchmark_results.md" in output
    # The hand-written table, with its Gemini row, is as it was.
    assert benchmark.read_bytes() == published
    assert (
        "Gemini"
        in published.decode("utf-8").split(START_MARKER)[1].split(END_MARKER)[0]
    )
