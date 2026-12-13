"""The rule reads the joined WER: a standalone "and" joined to the next word.

Runs made before 12 December 2026 recorded the plain WER only. Their saved
dev transcripts are scored again, so every run is ranked the same way.
"""

from __future__ import annotations

import json

import numpy as np
import pytest

from rawi_train import selection, stages
from rawi_train.data import Clip
from rawi_train.evaluate import by_the_rule, evaluate_dev, step_outputs, with_joined
from rawi_train.selection import CASABLANCA, MIXAT

# A Casablanca style reference: "and" written as a word of its own, twice.
SPACED = "رحنا و شفنا و رجعنا"
# The same sentence with each "and" attached, as Arabic is usually written.
ATTACHED = "رحنا وشفنا ورجعنا"
# One wrong word, in each spelling.
SPACED_WRONG = "رحنا و شفنا و رجعوا"
EASY = "واحد اثنين"


class _Model:
    training = False

    def eval(self):
        pass

    def train(self, mode=True):
        pass


class _Says:
    """Stands in for a model that writes one fixed text for every clip."""

    def __init__(self, text):
        self.text = text
        self.model = _Model()

    def transcribe(self, audio, max_new_tokens=256):
        return [self.text for _ in audio]


def _clips(text):
    return [Clip("x-00000", "x", np.zeros(160, dtype=np.float32), text)]


def test_a_standalone_and_costs_words_under_the_plain_wer_only(tmp_path):
    attached = evaluate_dev(_Says(ATTACHED), {"slice": _clips(SPACED)}, 1, tmp_path)
    # Five reference words, two of them "and". Attaching both reads as two
    # dropped words and two changed ones under the plain WER.
    assert attached["slice"]["wer"] == 80.0
    assert attached["slice"]["joined_wer"] == 0.0
    assert attached["slice"]["joined_cer"] == 0.0

    wrong = evaluate_dev(_Says(SPACED_WRONG), {"slice": _clips(SPACED)}, 1)
    # A real mistake counts under both: one of five words, one of three.
    assert wrong["slice"]["wer"] == 20.0
    assert wrong["slice"]["joined_wer"] == pytest.approx(33.33)


def test_the_rule_reads_the_joined_wer_and_keeps_the_plain_one_beside_it():
    scores = {
        MIXAT: {"wer": 10.0, "cer": 1.0, "joined_wer": 30.0, "joined_cer": 7.0},
        CASABLANCA: {"wer": 20.0, "cer": 2.0, "joined_wer": 50.0, "joined_cer": 9.0},
    }
    entry = selection.candidate(step=5, dev_scores=scores, casablanca_on=True)
    assert entry["selection_score"] == pytest.approx(40.0)
    assert entry["tie_break_cer"] == pytest.approx(8.0)
    assert entry["plain_score"] == pytest.approx(15.0)
    assert entry["metric_version"] == selection.METRIC_VERSION == 3
    off = selection.candidate(step=5, dev_scores=scores, casablanca_on=False)
    assert off["selection_score"] == pytest.approx(30.0)
    assert off["plain_score"] == pytest.approx(10.0)


def test_scores_that_hold_only_the_plain_wer_are_never_compared():
    plain_only = {
        MIXAT: {"wer": 10.0, "cer": 1.0},
        CASABLANCA: {"wer": 20.0, "cer": 2.0},
    }
    with pytest.raises(selection.PlainScoresError, match="joined WER"):
        selection.candidate(step=5, dev_scores=plain_only, casablanca_on=True)
    with pytest.raises(selection.PlainScoresError):
        selection.selection_score(plain_only, True)


def _save_outputs(run_dir, step, texts):
    """Write the dev transcripts of one step as a run saves them."""
    folder = step_outputs(run_dir, step)
    folder.mkdir(parents=True)
    for name, (reference, output) in texts.items():
        line = json.dumps({"id": "x", "reference": reference, "output": output})
        (folder / f"{name}.jsonl").write_text(line + "\n", encoding="utf-8")


def test_old_scores_get_their_joined_numbers_from_the_saved_transcripts(tmp_path):
    _save_outputs(tmp_path, 100, {MIXAT: (EASY, EASY), CASABLANCA: (SPACED, ATTACHED)})
    old = {MIXAT: {"wer": 0.0, "cer": 0.0}, CASABLANCA: {"wer": 80.0, "cer": 12.0}}

    filled = with_joined(old, step_outputs(tmp_path, 100))
    assert filled[CASABLANCA] == {
        "wer": 80.0,
        "cer": 12.0,
        "joined_wer": 0.0,
        "joined_cer": 0.0,
    }
    assert "joined_wer" not in old[CASABLANCA]

    record = {"step": 100, "casablanca_on": True, "dev_scores": old, "folder": "best-a"}
    record["selection_score"] = 40.0
    ruled = by_the_rule(record, tmp_path)
    assert ruled["selection_score"] == 0.0 and ruled["plain_score"] == 40.0
    assert ruled["folder"] == "best-a"

    # Scores that already hold the joined numbers are not read from files.
    assert with_joined(filled, tmp_path / "nowhere") == filled
    with pytest.raises(FileNotFoundError, match="cannot be worked out again"):
        with_joined(old, step_outputs(tmp_path, 200))


# A pause check that passes the gate against itself, so the runs below are
# candidates and only the WER decides between them.
QUIET_ENOUGH = {
    "quiet_after_wait": {"joined_wer": 30.0, "clips": 40},
    "loud_after_wait": {"joined_wer": 20.0, "clips": 40},
    "no_speech": {"words": 0, "clips": 12},
}


def _old_run(drive, name, passes, kept, pause_check=QUIET_ENOUGH):
    """A finished run with the plain WER only in its records, as the first
    runs left it.

    `passes` maps a step to the text the model wrote for the Casablanca dev
    clip at that step. `kept` is the step whose weights the run kept. With
    `pause_check` None the run has no pause check either, as on that day.
    """
    run_dir = drive / stages.RUNS / name
    records = {}
    for step, output in passes.items():
        _save_outputs(
            run_dir, step, {MIXAT: (EASY, EASY), CASABLANCA: (SPACED, output)}
        )
        scores = evaluate_dev(_Says(output), {CASABLANCA: _clips(SPACED)}, 1)
        plain = scores[CASABLANCA]["wer"]
        records[step] = {
            "run": "",
            "step": step,
            "casablanca_on": True,
            "selection_score": plain / 2,
            "tie_break_cer": scores[CASABLANCA]["cer"] / 2,
            "dev_scores": {
                MIXAT: {"wer": 0.0, "cer": 0.0, "clips": 1},
                CASABLANCA: {
                    "wer": plain,
                    "cer": scores[CASABLANCA]["cer"],
                    "clips": 1,
                },
            },
            "fingerprint": "old",
            # As many heritage terms as the unchanged model: the heritage
            # gate passes and has no say in these comparisons.
            "heritage_dev": {
                "joined_wer": 20.0,
                "terms_matched": 63,
                "terms_total": 108,
                "clips": 90,
            },
        }
        if pause_check is not None:
            records[step]["pause_check"] = pause_check
    lines = [json.dumps(record) for record in records.values()]
    (run_dir / stages.METRICS).write_text("\n".join(lines) + "\n", encoding="utf-8")
    best = {**records[kept], "folder": "best-a", "files": {}}
    (run_dir / stages.BEST).write_text(json.dumps(best), encoding="utf-8")
    run = {
        "run": name,
        "base": "cohere-transcribe-2",
        "kind": "cohere_asr_v2",
        "casablanca_on": True,
        "noise": False,
        "finished": True,
        "settings": {},
    }
    (run_dir / stages.RUN).write_text(json.dumps(run), encoding="utf-8")


def test_runs_made_before_the_change_are_ranked_by_the_joined_wer(tmp_path, capsys):
    # Run "spaced" kept step 100, its best by the plain WER (one real mistake,
    # "and" spelled like the reference). Its step 200 made no mistake but
    # attached each "and", which the plain WER punished.
    spaced = {0: ATTACHED, 100: SPACED_WRONG, 200: ATTACHED}
    _old_run(tmp_path, "spaced", spaced, kept=100)
    # Run "attached" made no mistake at its kept step and attaches "and".
    _old_run(tmp_path, "attached", {0: SPACED_WRONG, 100: ATTACHED}, kept=100)

    chosen = stages.run_select(drive_dir=tmp_path)

    by_name = {run["run"]: run for run in chosen["runs"]}
    assert by_name["spaced"]["best"]["plain_score"] == pytest.approx(10.0)
    assert by_name["attached"]["best"]["plain_score"] == pytest.approx(40.0)
    # The plain WER would have chosen "spaced". The rule chooses "attached".
    assert chosen["winner"]["run"] == "attached"
    assert chosen["winner"]["selection_score"] == 0.0
    assert chosen["metric_version"] == 3 and chosen["metric"] == selection.METRIC
    # The kept checkpoint of "spaced" is ranked by its own joined score, and
    # the table says that a step with a better one was not kept.
    assert by_name["spaced"]["best"]["step"] == 100
    assert by_name["spaced"]["best"]["selection_score"] == pytest.approx(
        16.67, abs=0.01
    )
    assert by_name["spaced"]["best_by_rule"] == {"step": 200, "selection_score": 0.0}
    assert by_name["attached"]["best_by_rule"]["step"] == 100
    table = capsys.readouterr().out
    assert "step 200 scored 0.00 by the rule, but its weights were not kept" in table
    assert table.count("were not kept") == 1
    assert "joined" in table and "plain" in table
    assert "Winner by the rule: attached at step 100" in table


def test_the_first_runs_are_ranked_in_the_table_and_are_not_candidates(
    tmp_path, capsys
):
    """They have no pause check, so the gate keeps them out."""
    spaced = {0: ATTACHED, 100: SPACED_WRONG, 200: ATTACHED}
    _old_run(tmp_path, "spaced", spaced, kept=100, pause_check=None)
    chosen = stages.run_select(drive_dir=tmp_path)
    assert chosen["winner"] is None
    best = chosen["runs"][0]["best"]
    assert best["selection_score"] == pytest.approx(16.67, abs=0.01)
    assert chosen["runs"][0]["best_by_rule"] == {"step": 200, "selection_score": 0.0}
    table = capsys.readouterr().out
    assert "no pause check" in table
    assert "step 200 scored 0.00 by the rule, but its weights were not kept" in table
    assert stages.NO_WINNER in table


def test_a_kept_checkpoint_whose_transcripts_are_gone_stops_the_selection(tmp_path):
    _old_run(tmp_path, "spaced", {0: ATTACHED, 100: SPACED_WRONG}, kept=100)
    for path in step_outputs(tmp_path / stages.RUNS / "spaced", 100).iterdir():
        path.unlink()
    with pytest.raises(FileNotFoundError, match="cannot be worked out again"):
        stages.run_select(drive_dir=tmp_path)
