import pytest

from rawi_bakeoff.audio import decode_audio
from rawi_bakeoff.config import (
    DATASETS,
    MODELS,
    REAL_DATASETS,
    REAL_MODELS,
    resolve_keys,
)
from rawi_bakeoff.data import (
    clip_ids,
    clips_from_rows,
    load_clips,
    sample_clips,
    sample_fake_outputs,
)


def test_casablanca_rows_become_clips_with_the_segment_id():
    rows = [
        {
            "audio": {"bytes": b"one", "path": None},
            "seg_id": "41108_1",
            "transcription": "هلا",
        },
        {
            "audio": {"bytes": b"two", "path": None},
            "seg_id": "41110_2",
            "transcription": None,
        },
    ]
    clips = list(clips_from_rows(DATASETS["casablanca_uae_test"], rows))
    assert [clip.clip_id for clip in clips] == [
        "casablanca_uae_test-00000",
        "casablanca_uae_test-00001",
    ]
    assert clips[0].source_id == "41108_1"
    assert clips[0].audio == b"one"
    assert clips[0].reference == "هلا"
    # A missing transcript becomes an empty reference, not the word "None".
    assert clips[1].reference == ""


def test_mixat_keeps_brackets_in_the_main_reference_only():
    rows = [
        {
            "audio": {"bytes": b"x", "path": None},
            "transcript": "في ال[Business] عندي",
            "transliteration": "في ال[بيزنيس] عندي",
        }
    ]
    (clip,) = clips_from_rows(DATASETS["mixat_test"], rows)
    assert clip.reference == "في ال[Business] عندي"
    # In the Arabic letter version the brackets sit inside a word.
    assert clip.extra_references == {"transliteration": "في البيزنيس عندي"}
    assert clip.source_id is None


def test_audio_is_read_from_a_path_when_bytes_are_missing(tmp_path):
    path = tmp_path / "clip.wav"
    path.write_bytes(b"from disk")
    rows = [{"audio": {"bytes": None, "path": str(path)}, "transcription": "x"}]
    (clip,) = clips_from_rows(DATASETS["casablanca_uae_test"], rows)
    assert clip.audio == b"from disk"


def test_audio_with_neither_bytes_nor_path_is_an_error():
    rows = [{"audio": {"bytes": None, "path": None}, "transcription": "x"}]
    with pytest.raises(ValueError, match="neither bytes nor a path"):
        list(clips_from_rows(DATASETS["casablanca_uae_test"], rows))


def test_clip_ids_respect_the_limit_and_the_split_size():
    spec = DATASETS["casablanca_uae_test"]
    assert clip_ids(spec, 2) == [
        "casablanca_uae_test-00000",
        "casablanca_uae_test-00001",
    ]
    assert len(clip_ids(spec, None)) == 813
    assert len(clip_ids(spec, 5000)) == 813


def test_sample_clips_decode_and_the_fake_model_knows_each_one():
    clips = sample_clips()
    assert len(clips) == DATASETS["sample"].expected_clips
    lengths = {len(decode_audio(clip.audio)) for clip in clips}
    assert lengths == set(sample_fake_outputs())
    assert [clip.clip_id for clip in load_clips(DATASETS["sample"], 2)] == [
        "sample-00000",
        "sample-00001",
    ]


def test_the_scored_test_sets_are_the_agreed_ones():
    mixat = DATASETS["mixat_test"]
    casablanca = DATASETS["casablanca_uae_test"]
    assert (mixat.repo, mixat.split) == ("sqrk/mixat-tri", "test")
    assert (casablanca.repo, casablanca.config, casablanca.split) == (
        "UBC-NLP/Casablanca",
        "UAE",
        "test",
    )
    # Pinned revisions, so the benchmark cannot drift under us.
    assert mixat.revision and casablanca.revision


def test_all_means_the_real_models_and_test_sets():
    assert resolve_keys("all", MODELS, REAL_MODELS, "model") == list(REAL_MODELS)
    assert "fake" not in REAL_MODELS
    assert "sample" not in REAL_DATASETS
    assert resolve_keys("fake, whisper-large-v3", MODELS, REAL_MODELS, "model") == [
        "fake",
        "whisper-large-v3",
    ]
    with pytest.raises(ValueError, match="unknown model: whisper-huge"):
        resolve_keys("whisper-huge", MODELS, REAL_MODELS, "model")
