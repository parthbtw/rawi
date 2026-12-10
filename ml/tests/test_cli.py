import json
import shutil

from rawi_bakeoff.cli import main
from rawi_bakeoff.config import DEFAULT_BENCHMARK_MD


def _glossary(tmp_path):
    path = tmp_path / "glossary.json"
    terms = [{"id": "sadu", "term": "سدو", "variants": []}]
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

    benchmark = tmp_path / "benchmark.md"
    shutil.copyfile(DEFAULT_BENCHMARK_MD, benchmark)
    assert main(["report", *common, "--benchmark-md", str(benchmark)]) == 0
    row = "| Fake model (dry run) | Built-in sample (dry run) | 16.7 | 9.1 | 100.0 |"
    assert row in capsys.readouterr().out
    assert row in benchmark.read_text(encoding="utf-8")
    assert row in (results / "benchmark_results.md").read_text(encoding="utf-8")
    scores = json.loads((results / "sample" / "fake" / "scores.json").read_text())
    assert scores["glossary_terms"] == 1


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
    assert "Results table saved to" in capsys.readouterr().out
    table = (results / "benchmark_results.md").read_text(encoding="utf-8")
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
