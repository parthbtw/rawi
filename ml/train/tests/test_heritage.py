"""The synthetic heritage training clips: what is accepted and what is held out.

The folder on Google Drive is rebuilt here from made up tones. Nothing in it
is trusted: every clip is checked against the committed training manifest,
and the heritage test set is refused whichever way it arrives.
"""

from __future__ import annotations

import hashlib
import json

import numpy as np
import pytest
import soundfile as sf

from rawi_eval import GlossaryTerm
from rawi_train import guard, heritage
from rawi_train.config import SAMPLE_RATE
from rawi_train.data import ClipStore
from rawi_train.guard import ForbiddenSplitError
from rawi_train.heritage import HeritageFolderError, Sentence
from rawi_train.prepare import store_path

# Made up heritage style sentences. The first word of each is its "term".
TRAIN = {
    "hr-001": ("المزاينة اليوم في الظفرة", ("voice-a", "voice-b")),
    "hr-002": ("المجاهيم لونها اسود", ("voice-b", "voice-c")),
    "hr-003": ("المزاينة تجمع ملاك الابل", ("voice-a", "voice-c")),
    "hr-004": ("المجاهيم غالية هالسنة", ("voice-a", "voice-b")),
}
TEST = {
    "ht-001": ("ابويه شارك في المزاينة", ("voice-uae",)),
    "ht-002": ("الصقار يدرب طيره", ("voice-uae",)),
}
TERMS = [
    GlossaryTerm(id="mazayna", term="مزاينة", distinctive=True),
    GlossaryTerm(id="majahim", term="مجاهيم", distinctive=True),
    GlossaryTerm(id="saqqar", term="صقار", distinctive=True),
]


def _write_manifest(path, sentences):
    lines = [
        json.dumps({"id": key, "text": text, "voices": list(voices)})
        for key, (text, voices) in sentences.items()
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _tone(index, rate=24_000, seconds=1.0):
    time = np.arange(int(rate * seconds)) / rate
    return (0.2 * np.sin(2 * np.pi * (200 + 30 * index) * time)).astype(np.float32)


class Drive:
    """A stand-in for MyDrive/rawi/heritage/train, with its committed manifests."""

    def __init__(self, root, train=TRAIN, test=TEST, provider="azure"):
        self.folder = root / "heritage" / "train"
        self.folder.mkdir(parents=True)
        self.manifest = _write_manifest(root / "train_manifest.jsonl", train)
        self.test_manifest = _write_manifest(root / "test_manifest.jsonl", test)
        self.dev_list = root / "heritage_train.dev.txt"
        self.dev_list.write_text("hr-002\n", encoding="utf-8")
        self.rows = []
        if provider is not None:
            self.set_provider(provider)
        for key, (text, voices) in train.items():
            for voice in voices:
                self.add(key, voice, text)
        self.write_index()

    def set_provider(self, name):
        record = json.dumps({"provider": name})
        (self.folder / heritage.PROVIDER).write_text(record, encoding="utf-8")

    def add(self, sentence_id, voice, text, **changes):
        clip_id = heritage.clip_name(sentence_id, voice)
        path = self.folder / f"{clip_id}.wav"
        sf.write(path, _tone(len(self.rows)), 24_000, subtype="PCM_16")
        row = {
            "clip_id": clip_id,
            "sentence_id": sentence_id,
            "voice": voice,
            "provider": "azure",
            "text": text,
            "file": path.name,
            "seconds": 1.0,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "synthetic": True,
            "checked_by_native_speaker": False,
            **changes,
        }
        self.rows.append(row)
        return row

    def write_index(self):
        lines = [json.dumps(row, ensure_ascii=False) for row in self.rows]
        (self.folder / heritage.INDEX).write_text(
            "\n".join(lines) + "\n", encoding="utf-8"
        )

    def load(self):
        return heritage.load_clips(
            self.folder, manifest=self.manifest, locked_manifest=self.test_manifest
        )

    def prepare(self, stores, **options):
        return heritage.prepare(
            stores,
            self.folder,
            manifest=self.manifest,
            locked_manifest=self.test_manifest,
            dev_list=self.dev_list,
            **options,
        )


@pytest.fixture
def drive(tmp_path):
    return Drive(tmp_path)


def test_every_clip_of_the_manifest_is_loaded_at_16_khz_with_the_manifest_text(drive):
    clips = drive.load()
    assert [clip.id for clip in clips] == [
        "hr-001__voice-a",
        "hr-001__voice-b",
        "hr-002__voice-b",
        "hr-002__voice-c",
        "hr-003__voice-a",
        "hr-003__voice-c",
        "hr-004__voice-a",
        "hr-004__voice-b",
    ]
    assert {clip.source for clip in clips} == {"heritage_train"}
    assert [clip.text for clip in clips[:2]] == [TRAIN["hr-001"][0]] * 2
    # One second at 24 kHz comes out as one second at 16 kHz.
    assert {len(clip.audio) for clip in clips} == {SAMPLE_RATE}
    assert clips[0].audio.dtype == np.float32
    assert 0.15 < float(np.abs(clips[0].audio).max()) < 0.25


@pytest.mark.parametrize("provider", ["fake", "other", None])
def test_a_folder_not_voiced_by_azure_is_refused(tmp_path, provider):
    drive = Drive(tmp_path, provider=provider)
    with pytest.raises(HeritageFolderError, match="voiced by azure"):
        drive.load()


def test_a_folder_without_an_index_is_refused(drive):
    (drive.folder / heritage.INDEX).unlink()
    with pytest.raises(HeritageFolderError, match=r"heritage\.ipynb"):
        drive.load()


def test_a_clip_missing_from_the_index_is_refused(drive):
    drive.rows.pop(3)
    drive.write_index()
    with pytest.raises(HeritageFolderError, match="1 of 8 heritage training clips"):
        drive.load()


def test_a_clip_missing_from_the_folder_is_refused(drive):
    (drive.folder / "hr-003__voice-c.wav").unlink()
    with pytest.raises(HeritageFolderError, match="not in the folder"):
        drive.load()


def test_a_file_that_is_not_the_one_the_index_recorded_is_refused(drive):
    path = drive.folder / "hr-002__voice-b.wav"
    sf.write(path, _tone(40), 24_000, subtype="PCM_16")
    with pytest.raises(HeritageFolderError, match="not the file the index recorded"):
        drive.load()


def test_a_clip_voiced_from_another_text_than_the_manifest_is_refused(drive):
    drive.rows[0]["text"] = TRAIN["hr-001"][0] + " اليوم"
    drive.write_index()
    with pytest.raises(HeritageFolderError, match="another text"):
        drive.load()


def test_a_clip_the_manifest_does_not_ask_for_is_refused(drive):
    # A real sentence spoken by a voice the manifest does not list for it.
    drive.add("hr-001", "voice-c", TRAIN["hr-001"][0])
    drive.write_index()
    with pytest.raises(HeritageFolderError, match="not a clip of"):
        drive.load()


@pytest.mark.parametrize(
    ("sentence_id", "voice", "text"),
    [
        # A test sentence under its own id.
        ("ht-001", "voice-a", TEST["ht-001"][0]),
        # A test sentence id with another text, as if the sentence was edited.
        ("ht-002", "voice-a", "جملة ثانية عن الصقور"),
        # A test sentence copied under a training id, with a mark added that
        # the scoring normalisation removes.
        ("hr-001", "voice-a", TEST["ht-002"][0] + "."),
        # A training sentence spoken by a voice of the test set.
        ("hr-001", "voice-uae", TRAIN["hr-001"][0]),
    ],
)
def test_anything_of_the_heritage_test_set_is_refused(drive, sentence_id, voice, text):
    drive.add(sentence_id, voice, text)
    drive.write_index()
    with pytest.raises(ForbiddenSplitError, match="heritage test set"):
        drive.load()


def test_the_folder_of_the_test_set_is_refused_whole(tmp_path):
    # The same layout as the training folder, holding the test sentences.
    drive = Drive(tmp_path, train=TEST)
    drive.manifest = _write_manifest(tmp_path / "train_manifest.jsonl", TRAIN)
    with pytest.raises(ForbiddenSplitError, match="heritage test set"):
        drive.load()


@pytest.mark.parametrize("change", [{"provider": "fake"}, {"synthetic": False}])
def test_a_clip_not_recorded_as_synthetic_azure_speech_is_refused(drive, change):
    drive.rows[2].update(change)
    drive.write_index()
    with pytest.raises(HeritageFolderError, match="not recorded as synthetic"):
        drive.load()


def test_a_later_line_of_the_index_replaces_an_earlier_one(drive):
    # A run cut off and started again can leave two lines for one clip.
    stale = {**drive.rows[0], "sha256": "0" * 64}
    drive.rows.insert(0, stale)
    drive.write_index()
    assert len(drive.load()) == 8


def test_a_clip_too_short_to_train_on_is_refused(drive):
    path = drive.folder / "hr-004__voice-b.wav"
    sf.write(path, _tone(1, seconds=0.2), 24_000, subtype="PCM_16")
    drive.rows[-1]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    drive.write_index()
    with pytest.raises(HeritageFolderError, match="too short or too long"):
        drive.load()


def test_a_dev_sentence_is_held_out_with_all_its_voices(drive, tmp_path):
    stores = tmp_path / "stores"
    report = drive.prepare(stores)
    assert report["clips"] == 8 and report["train"] == 6 and report["dev"] == 2
    assert report["dev_sentences"] == 1 and report["reused"] is False
    train = ClipStore(store_path(stores, heritage.SOURCE, "train"))
    dev = ClipStore(store_path(stores, heritage.SOURCE, "dev"))
    assert [record["id"] for record in dev.records] == [
        "hr-002__voice-b",
        "hr-002__voice-c",
    ]
    assert not any(record["id"].startswith("hr-002") for record in train.records)
    assert len(train) == 6
    assert train[0].text == TRAIN["hr-001"][0] and train[0].source == "heritage_train"


def test_a_dev_list_that_names_an_unknown_sentence_is_refused(drive, tmp_path):
    drive.dev_list.write_text("hr-002\nhr-999\n", encoding="utf-8")
    with pytest.raises(HeritageFolderError, match="hr-999"):
        drive.prepare(tmp_path / "stores")


def test_the_stores_are_reused_until_the_folder_or_the_dev_list_changes(
    drive, tmp_path, monkeypatch
):
    stores = tmp_path / "stores"
    drive.prepare(stores)
    loads = []
    real = heritage.load_clips

    def counting(*arguments, **options):
        loads.append(1)
        return real(*arguments, **options)

    monkeypatch.setattr(heritage, "load_clips", counting)
    assert drive.prepare(stores)["reused"] is True and loads == []

    # A clip voiced again has another SHA-256 in the index.
    path = drive.folder / "hr-001__voice-a.wav"
    sf.write(path, _tone(77), 24_000, subtype="PCM_16")
    drive.rows[0]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    drive.write_index()
    assert drive.prepare(stores)["reused"] is False and loads == [1]

    drive.dev_list.write_text("hr-004\n", encoding="utf-8")
    report = drive.prepare(stores)
    assert report["reused"] is False and loads == [1, 1]
    dev = ClipStore(store_path(stores, heritage.SOURCE, "dev"))
    assert {heritage.sentence_of(record["id"]) for record in dev.records} == {"hr-004"}

    # Stores built from made up audio are never taken for the real ones.
    assert drive.prepare(stores, sample_run=True)["reused"] is False
    assert drive.prepare(stores)["reused"] is False


def test_a_folder_that_went_bad_is_not_hidden_by_stores_built_before(drive, tmp_path):
    stores = tmp_path / "stores"
    drive.prepare(stores)
    drive.set_provider("fake")
    with pytest.raises(HeritageFolderError, match="voiced by azure"):
        drive.prepare(stores)


def test_a_transcript_too_long_for_whisper_is_left_out_of_training_only(
    drive, tmp_path
):
    long_ones = {TRAIN["hr-001"][0], TRAIN["hr-002"][0]}
    report = drive.prepare(tmp_path / "stores", too_long=lambda text: text in long_ones)
    # hr-001 is a training sentence and is dropped. hr-002 is the dev sentence.
    assert report["train"] == 4 and report["too_long"] == 2 and report["dev"] == 2


def test_the_dry_run_stores_use_committed_sentences_and_made_up_audio(tmp_path):
    stores = tmp_path / "stores"
    report = heritage.prepare(stores, None, sample_run=True)
    assert report["sample"] is True
    assert report["clips"] == 18 and report["train"] == 12 and report["dev"] == 6
    manifest = heritage.read_manifest(heritage.MANIFEST)
    for part in ("train", "dev"):
        for clip in ClipStore(store_path(stores, heritage.SOURCE, part)):
            assert clip.text == manifest[heritage.sentence_of(clip.id)].text
    with pytest.raises(ValueError, match="needs its folder"):
        heritage.prepare(tmp_path / "other", None)


def _sentences(texts):
    return {
        f"s-{index}": Sentence(f"s-{index}", text, ("voice-a",))
        for index, text in enumerate(texts)
    }


def test_no_dev_sentence_takes_a_term_out_of_training():
    texts = ["المزاينة اليوم"] * 4 + ["المجاهيم هنا"] * 3 + ["الصقار واحد"]
    sentences = _sentences(texts)
    chosen = heritage.choose_dev(sentences, TERMS, count=5, seed=1)
    assert len(chosen) == 5 and chosen == sorted(chosen)
    # The only sentence with its term is never a dev sentence, and one
    # sentence of every other term stays in training.
    assert "s-7" not in chosen
    left = [sentences[key].text for key in sentences if key not in chosen]
    assert sorted(left) == ["الصقار واحد", "المجاهيم هنا", "المزاينة اليوم"]
    # The draw depends on the seed and the ids alone.
    shuffled = dict(reversed(list(sentences.items())))
    assert heritage.choose_dev(shuffled, TERMS, count=5, seed=1) == chosen
    others = {
        tuple(heritage.choose_dev(sentences, TERMS, 3, seed)) for seed in range(8)
    }
    assert len(others) > 1
    with pytest.raises(ValueError, match="Only 5 sentences"):
        heritage.choose_dev(sentences, TERMS, count=6, seed=1)


def test_the_committed_dev_list_holds_out_30_sentences_and_no_term():
    sentences = heritage.read_manifest(heritage.MANIFEST)
    dev_ids = heritage.read_dev_ids()
    assert len(dev_ids) == len(set(dev_ids)) == heritage.DEV_SENTENCES == 30
    assert set(dev_ids) <= set(sentences)
    assert len(sentences) == 174 and len(heritage.expected_clips(sentences)) == 522
    terms = heritage.scored_terms()
    held = {
        key: heritage.terms_in(value.text, terms) for key, value in sentences.items()
    }
    in_dev = set().union(*(held[key] for key in dev_ids))
    in_training = set().union(*(held[key] for key in sentences if key not in dev_ids))
    assert in_dev and in_dev <= in_training
    # Every distinctive term of the set is still trained on.
    assert in_training == set().union(*held.values())
    # No dev sentence and no training sentence is a heritage test sentence.
    locked = guard.heritage_test_set()
    assert len(locked.ids) == 156 and len(locked.voices) == 2
    for value in sentences.values():
        for voice in value.voices:
            name = heritage.clip_name(value.id, voice)
            guard.check_heritage_clip(locked, name, value.id, voice, value.text)


def test_only_verified_distinctive_terms_are_counted():
    from rawi_eval import load_glossary

    terms = heritage.scored_terms()
    assert terms and all(term.distinctive and term.verified for term in terms)
    assert len(terms) < len(load_glossary(heritage.GLOSSARY))


def test_the_committed_dev_list_is_the_draw_of_the_seed_it_names():
    """Under the glossary of 12 December 2026. The list itself is what counts."""
    sentences = heritage.read_manifest(heritage.MANIFEST)
    drawn = heritage.choose_dev(sentences, heritage.scored_terms())
    if drawn != heritage.read_dev_ids():
        pytest.skip("The glossary changed since the dev list was drawn.")
    # The numbers ml/train/SELECTION.md gives for the dev slice.
    terms = heritage.scored_terms()
    texts = [sentences[key].text for key in drawn for _ in sentences[key].voices]
    assert len(texts) == 90
    assert heritage.score(texts, texts, terms)["terms_total"] == 108
    assert len(set().union(*(heritage.terms_in(text, terms) for text in texts))) == 34


def test_the_heritage_score_counts_terms_and_both_wers():
    references = ["راحوا و شافوا المزاينة", "المجاهيم غالية"]
    perfect = heritage.score(references, references, TERMS)
    assert perfect["terms_matched"] == perfect["terms_total"] == 2
    assert perfect["joined_wer"] == perfect["wer"] == 0.0 and perfect["clips"] == 2
    # The "and" attached and one term misspelled.
    outputs = ["راحوا وشافوا المزاينة", "المياهيم غالية"]
    scores = heritage.score(references, outputs, TERMS)
    assert scores["terms_matched"] == 1 and scores["terms_total"] == 2
    # Joined: 1 wrong word of 5. Plain: the attached "and" costs two more of 6.
    assert scores["joined_wer"] == 20.0
    assert scores["wer"] == 50.0
    assert heritage.shown(scores) == (
        f"WER 20.0 (plain 50.0) CER {scores['joined_cer']}, 1 of 2 distinctive terms"
    )


class _Model:
    training = True

    def eval(self):
        self.training = False

    def train(self, mode=True):
        self.training = mode


class _Echo:
    """Stands in for a model that writes a fixed text per clip length."""

    def __init__(self, texts):
        self.texts = texts
        self.model = _Model()

    def transcribe(self, audio, max_new_tokens=256):
        assert self.model.training is False
        return [self.texts[len(samples)] for samples in audio]


def test_the_heritage_dev_report_saves_its_transcripts(drive, tmp_path):
    clips = drive.load()[:3]
    clips = [
        type(clip)(clip.id, clip.source, clip.audio[: 1000 + index], clip.text)
        for index, clip in enumerate(clips)
    ]
    texts = {len(clip.audio): clip.text for clip in clips}
    texts[1002] = "شي ثاني"
    adapter = _Echo(texts)
    scores = heritage.run(adapter, clips, TERMS, 2, tmp_path / "out")
    assert adapter.model.training is True
    assert scores["clips"] == 3
    assert scores["terms_matched"] == 2 and scores["terms_total"] == 3
    lines = (tmp_path / "out" / "heritage_dev.jsonl").read_text(encoding="utf-8")
    rows = [json.loads(line) for line in lines.splitlines()]
    assert [row["id"] for row in rows] == [clip.id for clip in clips]
    assert rows[2] == {
        "id": clips[2].id,
        "reference": clips[2].text,
        "output": "شي ثاني",
    }


def _voiced_by_the_heritage_notebook(out, set_name, provider):
    """The folder the heritage notebook saves, written by its own code.

    The voices are the tones of its dry run. `provider` is the name the
    folder is recorded under, which is "azure" for the real set.
    """
    import sys

    sys.path.insert(0, str(heritage.REPO_ROOT / "ml" / "scripts"))
    from rawi_heritage import generate, manifest, tts

    class Tones(tts.FakeSynthesizer):
        name = provider

    generate.generate(
        out, set_name, manifest.load_manifest(set_name), Tones(), log=lambda line: None
    )
    return out / set_name


def test_the_prepare_step_reads_the_folder_the_heritage_notebook_writes(
    tmp_path, tiny_models, capsys
):
    """The real training manifest, voiced into a folder: 522 clips, 90 held out."""
    from rawi_train import stages

    folder = _voiced_by_the_heritage_notebook(tmp_path / "drive", "train", "azure")
    stores = tmp_path / "stores"

    report = stages.run_prepare(stores_dir=stores, source_keys=(), heritage_dir=folder)

    entry = report[heritage.SOURCE]
    assert entry["clips"] == 522 and entry["train"] == 432 and entry["dev"] == 90
    assert entry["dev_sentences"] == 30 and entry["too_long"] == 0
    dev = ClipStore(store_path(stores, heritage.SOURCE, "dev"))
    assert {heritage.sentence_of(record["id"]) for record in dev.records} == set(
        heritage.read_dev_ids()
    )
    train = ClipStore(store_path(stores, heritage.SOURCE, "train"))
    sentences = heritage.read_manifest(heritage.MANIFEST)
    assert train[0].id == "hr-001__ar-OM-AyshaNeural"
    assert train[0].text == sentences["hr-001"].text
    shown = capsys.readouterr().out
    assert "Preparing Heritage training set (synthetic)" in shown
    assert "522 clips: 432 train clips" in shown
    assert "90 dev clips of 30 held out sentences" in shown

    # Without the folder nothing is built, and the step says what that means.
    other = stages.run_prepare(stores_dir=tmp_path / "other", source_keys=())
    assert heritage.SOURCE not in other
    assert (
        "not prepared, because no --heritage-dir was given" in capsys.readouterr().out
    )
    assert not (tmp_path / "other" / heritage.SOURCE).exists()


def test_the_test_folder_and_a_dry_run_folder_of_the_heritage_notebook_are_refused(
    tmp_path,
):
    # The heritage test set as the notebook saves it, recorded as real speech.
    test_folder = _voiced_by_the_heritage_notebook(tmp_path / "real", "test", "azure")
    with pytest.raises(ForbiddenSplitError, match="heritage test set"):
        heritage.load_clips(test_folder)
    with pytest.raises(ForbiddenSplitError, match="heritage test set"):
        heritage.prepare(tmp_path / "stores", test_folder)
    # The training set as a dry run of the notebook saves it: test tones.
    dry = _voiced_by_the_heritage_notebook(tmp_path / "dry", "train", "fake")
    with pytest.raises(HeritageFolderError, match="voiced by azure"):
        heritage.prepare(tmp_path / "stores", dry)
    assert not (tmp_path / "stores").exists()


def test_the_prepare_command_passes_the_heritage_folder_on(tmp_path, monkeypatch):
    from rawi_train import stages
    from rawi_train.cli import main

    calls = []
    monkeypatch.setattr(stages, "run_prepare", lambda **options: calls.append(options))
    monkeypatch.setattr(stages, "write_result", lambda path, result: None)
    folder = tmp_path / "heritage" / "train"
    main(["prepare", "--stores", str(tmp_path), "--heritage-dir", str(folder)])
    main(["prepare", "--stores", str(tmp_path)])
    assert [call["heritage_dir"] for call in calls] == [folder, None]
