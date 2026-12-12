"""Scoring models on the heritage test set with the bake-off scripts."""

import json

import pytest

from rawi_bakeoff.cli import main
from rawi_bakeoff.config import (
    DATASETS,
    HERITAGE,
    HERITAGE_LABEL,
    REAL_DATASETS,
    REAL_MODELS,
)
from rawi_bakeoff.data import (
    HERITAGE_AUDIO_ENV,
    HeritageAudioError,
    clip_ids,
    heritage_files,
    heritage_provider,
    load_clips,
)
from rawi_bakeoff.report import results_block
from rawi_bakeoff.runner import SCORED, run_bakeoff
from rawi_bakeoff.samples import hits_text, term_hits
from rawi_bakeoff.store import ResultStore
from rawi_bakeoff.transcribers import Output, Transcriber
from rawi_eval import load_glossary
from rawi_heritage import LABEL
from rawi_heritage.generate import generate
from rawi_heritage.manifest import (
    DEFAULT_GLOSSARY,
    TEST,
    clips,
    coverage,
    load_manifest,
)
from rawi_heritage.tts import FakeSynthesizer

HERITAGE_TEST = DATASETS["heritage_test"]
SENTENCES = load_manifest(TEST)


@pytest.fixture(scope="module")
def audio(tmp_path_factory):
    """The whole heritage test set, voiced by the fake voice."""
    out = tmp_path_factory.mktemp("heritage-audio")
    generate(out, TEST, SENTENCES, FakeSynthesizer(), log=lambda _: None)
    return out


@pytest.fixture
def heritage_audio(audio, monkeypatch):
    monkeypatch.setenv(HERITAGE_AUDIO_ENV, str(audio))
    return audio


class Reader(Transcriber):
    """Writes each sentence as it is, or with words dropped, in clip order."""

    def __init__(self, spec, *, drop_from=None) -> None:
        super().__init__(spec)
        self.texts = [clip.text for clip in clips(SENTENCES)]
        self.drop_from = drop_from
        self.clips_seen = 0

    def transcribe(self, audio):
        outputs = []
        for _ in audio:
            text = self.texts[self.clips_seen]
            if self.drop_from is not None and self.clips_seen >= self.drop_from:
                text = ""
            outputs.append(Output(text=text))
            self.clips_seen += 1
        return outputs


def test_the_heritage_test_set_is_labelled_and_never_part_of_all():
    assert HERITAGE_TEST.source == HERITAGE
    assert HERITAGE_TEST.label == HERITAGE_LABEL
    assert "synthetic" in HERITAGE_LABEL
    assert "not checked by a native speaker" in HERITAGE_LABEL
    assert "heritage_test" not in REAL_DATASETS


def test_the_expected_clip_count_is_the_size_of_the_frozen_manifest():
    assert HERITAGE_TEST.expected_clips == len(clips(SENTENCES))
    ids = clip_ids(HERITAGE_TEST, None)
    assert len(ids) == HERITAGE_TEST.expected_clips
    assert ids[0] == "ht-001__ar-AE-FatimaNeural"
    assert clip_ids(HERITAGE_TEST, 2) == ids[:2]


def test_heritage_clips_pair_saved_speech_with_the_sentence(heritage_audio):
    loaded = list(load_clips(HERITAGE_TEST, 4))
    assert [clip.clip_id for clip in loaded] == clip_ids(HERITAGE_TEST, 4)
    assert [clip.index for clip in loaded] == [0, 1, 2, 3]
    assert loaded[0].reference == SENTENCES[0].text
    assert loaded[0].source_id == SENTENCES[0].id
    assert loaded[0].audio[:4] == b"RIFF"
    # Only the test folder is read. The training audio is not needed.
    assert not (heritage_audio / "train").exists()


def test_the_audio_folder_must_be_named(monkeypatch):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    with pytest.raises(HeritageAudioError, match="Pass --heritage-audio"):
        heritage_files()


def test_a_missing_clip_stops_the_set_before_anything_is_scored(tmp_path, monkeypatch):
    few = SENTENCES[:2]
    generate(tmp_path, TEST, few, FakeSynthesizer(), log=lambda _: None)
    monkeypatch.setenv(HERITAGE_AUDIO_ENV, str(tmp_path))
    assert len(heritage_files(2)) == 2
    total = HERITAGE_TEST.expected_clips
    with pytest.raises(
        HeritageAudioError, match=f"{total - 2} of {total} heritage test clips"
    ):
        heritage_files()


def test_a_changed_test_manifest_is_refused(heritage_audio, monkeypatch):
    monkeypatch.setattr(
        "rawi_bakeoff.data.heritage_manifest.frozen_digest", lambda: "0" * 64
    )
    with pytest.raises(HeritageAudioError, match="differs from its frozen digest"):
        clip_ids(HERITAGE_TEST, None)


def test_baseline_and_fine_tuned_are_scored_as_matched_of_total(
    heritage_audio, tmp_path
):
    store = ResultStore(tmp_path / "results")
    terms = load_glossary(DEFAULT_GLOSSARY)
    # What a perfect transcript scores, worked out from the manifest itself,
    # so the glossary thread can add terms without breaking this test.
    total = sum(coverage(SENTENCES, terms).values())
    assert total >= len(SENTENCES)

    half = len(clips(SENTENCES)) // 2
    built = []

    def build(spec):
        # The baseline goes silent half way. The other model writes it all.
        drop = half if spec.key == "cohere-transcribe-2" else None
        built.append(Reader(spec, drop_from=drop))
        return built[-1]

    outcomes = run_bakeoff(
        store,
        ["heritage_test"],
        ["cohere-transcribe-2", "whisper-large-v3"],
        terms,
        build=build,
        log=lambda _: None,
    )
    assert [o.status for o in outcomes] == [SCORED, SCORED]
    assert [model.clips_seen for model in built] == [half * 2, half * 2]

    baseline = store.load_scores("heritage_test", "cohere-transcribe-2", 3)
    perfect = store.load_scores("heritage_test", "whisper-large-v3", 3)
    assert baseline["complete"] and perfect["complete"]
    assert perfect["wer"]["rate"] == 0
    assert (perfect["heritage"]["matched"], perfect["heritage"]["total"]) == (
        total,
        total,
    )
    assert baseline["heritage"]["total"] == total
    assert 0 < baseline["heritage"]["matched"] < total
    # Only distinctive terms are counted, on both rows alike.
    assert (
        baseline["heritage"]["scope"] == perfect["heritage"]["scope"] == ("distinctive")
    )

    block = results_block([perfect, baseline], 3)
    assert (
        f"| Whisper large-v3 | {HERITAGE_LABEL} | 0.0 | 0.0 | 0.0 "
        f"| {total} of {total} |" in block
    )
    assert f"| {baseline['heritage']['matched']} of {total} |" in block
    assert LABEL in block


def test_the_command_checks_the_heritage_audio_before_loading_a_model(
    tmp_path, capsys, monkeypatch
):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    run = ["run", "--results-dir", str(tmp_path / "results")]
    run += ["--datasets", "heritage_test", "--models", "fake"]
    assert main(run) == 2
    assert "Pass --heritage-audio" in capsys.readouterr().out

    assert main([*run, "--heritage-audio", str(tmp_path / "empty")]) == 2
    output = capsys.readouterr().out
    assert "heritage test clips are not in" in output
    assert "Run the heritage notebook to the end first." in output
    # No model section was started and nothing was saved.
    assert "==" not in output
    assert not (tmp_path / "results").exists()


def test_the_command_scores_the_heritage_test_set(audio, tmp_path, capsys, monkeypatch):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    results = tmp_path / "results"
    run = ["run", "--results-dir", str(results), "--heritage-audio", str(audio)]
    assert main([*run, "--datasets", "heritage_test", "--models", "fake"]) == 0
    output = capsys.readouterr().out
    assert f"Fake model (dry run) on {HERITAGE_LABEL}: scored" in output
    scores = json.loads(
        (results / "heritage_test" / "fake" / "scores.v3.json").read_text()
    )
    assert scores["clips"] == HERITAGE_TEST.expected_clips
    assert scores["complete"] is True


def test_the_test_tones_of_a_dry_run_are_refused_for_a_real_model(
    audio, tmp_path, capsys, monkeypatch
):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    monkeypatch.setenv(HERITAGE_AUDIO_ENV, str(audio))
    assert heritage_provider() == "fake"
    monkeypatch.delenv(HERITAGE_AUDIO_ENV)
    results = tmp_path / "results"
    run = ["run", "--results-dir", str(results), "--heritage-audio", str(audio)]
    run += ["--datasets", "heritage_test"]

    assert main([*run, "--models", REAL_MODELS[0]]) == 2
    output = capsys.readouterr().out
    assert "test tones of a dry run, not speech. Nothing was run." in output
    # A real model next to the fake one is refused as well.
    assert main([*run, "--models", f"fake,{REAL_MODELS[0]}"]) == 2
    # No model section was started and nothing was saved.
    assert "==" not in output + capsys.readouterr().out
    assert not results.exists()


def test_the_provider_of_the_heritage_audio_is_read_from_its_record(
    tmp_path, monkeypatch
):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    assert heritage_provider() is None
    # A folder voiced before the record existed says nothing, and is allowed.
    monkeypatch.setenv(HERITAGE_AUDIO_ENV, str(tmp_path))
    assert heritage_provider() is None


def test_term_hits_lists_the_shortest_clips_with_every_term_right(store, terms):
    def record(index, reference, hypothesis, seconds, **extra):
        return {
            "clip_id": f"clip-{index}",
            "index": index,
            "reference": reference,
            "hypothesis": hypothesis,
            "duration_s": seconds,
            **extra,
        }

    store.append_records(
        "heritage_test",
        "fake",
        [
            # Right, but long.
            record(0, "تعلمت السدو من امي", "تعلمت السدو من امي", 6.0),
            # The term was misheard.
            record(1, "الصقار يدرب الطير", "الصقر يدرب الطير", 2.0),
            # Right and short, so it comes first.
            record(2, "هذي مزاينة الابل", "هاذي مزاينه الابل", 3.0),
            # Two terms, one of them missed.
            record(3, "السدو في مزاينة الظفرة", "السدو في الظفرة", 2.5),
            # No distinctive term: the she camel is an everyday word.
            record(4, "هذي ناقة", "هذي ناقة", 1.0),
            # A failed clip never counts, whatever its text.
            record(5, "السدو", "السدو", 1.0, error="boom"),
        ],
    )
    hits = term_hits(store, "heritage_test", "fake", terms)
    assert [hit["clip_id"] for hit in hits] == ["clip-2", "clip-0"]
    assert hits[0]["terms"] == ["mazayna"]
    assert term_hits(store, "heritage_test", "fake", terms, top=1) == hits[:1]

    text = hits_text("Model", "Set", hits)
    assert text.splitlines()[0] == "== Model on Set =="
    assert "clip-2  3.0 s, terms: mazayna" in text
    assert "No clip had every" in hits_text("Model", "Set", [])


def test_the_term_hits_command_lists_every_model_scored_on_the_set(
    audio, tmp_path, capsys, monkeypatch
):
    monkeypatch.delenv(HERITAGE_AUDIO_ENV, raising=False)
    results = tmp_path / "results"
    common = ["--results-dir", str(results)]
    assert main(["term-hits", *common]) == 2
    assert "no saved transcripts for heritage_test" in capsys.readouterr().out

    run = ["run", *common, "--heritage-audio", str(audio), "--limit", "3"]
    assert main([*run, "--datasets", "heritage_test", "--models", "fake"]) == 0
    capsys.readouterr()
    assert main(["term-hits", *common]) == 0
    output = capsys.readouterr().out
    assert f"== Fake model (dry run) on {HERITAGE_LABEL} ==" in output
    # The fake model writes nothing for these clips, so it has no hit.
    assert "No clip had every distinctive term written right." in output
