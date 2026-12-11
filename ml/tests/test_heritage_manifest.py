"""The heritage manifests in ml/heritage, and the checks that guard them."""

import json

import pytest

from rawi_eval import GlossaryTerm, distinctive_terms, load_glossary, normalise
from rawi_heritage import LABEL
from rawi_heritage.cli import main
from rawi_heritage.manifest import (
    DEFAULT_GLOSSARY,
    HERITAGE_DIR,
    TEST,
    TRAIN,
    Sentence,
    clips,
    coverage,
    digest,
    distinctive_in,
    frozen_digest,
    load_manifest,
    load_voices,
    problems,
)

SADU = GlossaryTerm(id="sadu", term="سدو", distinctive=True)
TAMR = GlossaryTerm(id="tamr", term="تمر")
RAZEEF = GlossaryTerm(id="razeef", term="رزيف", distinctive=True, verified=False)
TERMS = [SADU, TAMR, RAZEEF]
VOICES = {"provider": "azure", "test": ["voice-a"], "train": ["voice-b", "voice-c"]}


def _sentence(sentence_id, text, *voices):
    return Sentence(id=sentence_id, text=text, voices=tuple(voices))


# The real manifests.


@pytest.fixture(scope="module")
def real():
    return {
        "test": load_manifest(TEST),
        "train": load_manifest(TRAIN),
        "voices": load_voices(),
        "terms": load_glossary(DEFAULT_GLOSSARY),
    }


def test_the_real_manifests_have_no_problems(real):
    assert problems(real["test"], real["train"], real["voices"], real["terms"]) == []


def test_no_sentence_is_shared_between_the_test_and_the_training_set(real):
    test_texts = {normalise(sentence.text) for sentence in real["test"]}
    train_texts = {normalise(sentence.text) for sentence in real["train"]}
    assert len(test_texts) == len(real["test"])
    assert len(train_texts) == len(real["train"])
    assert test_texts.isdisjoint(train_texts)


def test_no_voice_is_shared_between_the_test_and_the_training_set(real):
    test_voices = {voice for sentence in real["test"] for voice in sentence.voices}
    train_voices = {voice for sentence in real["train"] for voice in sentence.voices}
    assert test_voices and train_voices
    assert test_voices.isdisjoint(train_voices)
    assert test_voices <= set(real["voices"]["test"])
    assert train_voices <= set(real["voices"]["train"])
    assert set(real["voices"]["test"]).isdisjoint(real["voices"]["train"])


def test_the_test_set_uses_uae_voices_and_the_training_set_does_not(real):
    assert all(voice.startswith("ar-AE-") for voice in real["voices"]["test"])
    assert not any(voice.startswith("ar-AE-") for voice in real["voices"]["train"])


def test_the_test_set_is_about_150_sentences_with_a_distinctive_term_each(real):
    assert 140 <= len(real["test"]) <= 170
    for sentence in real["test"]:
        assert distinctive_in(sentence.text, real["terms"]), sentence.id


def test_the_sets_cover_most_distinctive_terms_and_skip_unverified_ones(real):
    wanted = {term.id for term in distinctive_terms(real["terms"])}
    for name in ("test", "train"):
        covered = set(coverage(real[name], real["terms"]))
        assert covered <= wanted
        # Not every term must be covered, so the glossary can still grow, but
        # a set that covers few of them would not be a heritage set.
        assert len(covered) >= 0.75 * len(wanted)
    # Entries that still need review are kept out of both sets.
    unverified = [
        GlossaryTerm(term.id, term.term, term.variants, distinctive=True)
        for term in real["terms"]
        if not term.verified
    ]
    for name in ("test", "train"):
        assert coverage(real[name], unverified) == {}


def test_the_test_manifest_is_frozen():
    assert digest(TEST) == frozen_digest()


def test_sentences_are_plain_arabic_text(real):
    for sentence in [*real["test"], *real["train"]]:
        assert not any(char.isdigit() for char in sentence.text), sentence.id
        assert not any("a" <= char.lower() <= "z" for char in sentence.text), (
            sentence.id
        )
        assert "\N{EM DASH}" not in sentence.text
        assert 4 <= len(normalise(sentence.text).split()) <= 14, sentence.id


def test_every_clip_id_is_unique_and_safe_as_a_file_name(real):
    ids = [clip.clip_id for name in ("test", "train") for clip in clips(real[name])]
    assert len(ids) == len(set(ids))
    for clip_id in ids:
        assert clip_id.replace("-", "").replace("_", "").isalnum()


# The checks themselves, on small made up manifests.


def test_a_sound_pair_of_manifests_has_no_problems():
    test = [_sentence("t1", "تعلمت السدو", "voice-a")]
    train = [_sentence("r1", "السدو حرفة", "voice-b", "voice-c")]
    assert problems(test, train, VOICES, TERMS) == []


def test_a_sentence_in_both_sets_is_a_problem_even_with_other_punctuation():
    test = [_sentence("t1", "تعلمت السدو.", "voice-a")]
    train = [_sentence("r1", "تعلمت السدو", "voice-b")]
    (problem,) = problems(test, train, VOICES, TERMS)
    assert "t1 of the test set is also in the training set as r1" in problem


def test_a_voice_in_both_sets_is_a_problem():
    test = [_sentence("t1", "تعلمت السدو", "voice-a")]
    train = [_sentence("r1", "السدو حرفة", "voice-a")]
    found = problems(test, train, VOICES, TERMS)
    assert "train: r1 uses voice voice-a, which is not in the train voice list" in found
    assert "voice voice-a speaks in both the test and the training set" in found


def test_a_voice_listed_for_both_sets_is_a_problem():
    voices = {"provider": "azure", "test": ["voice-a"], "train": ["voice-a"]}
    test = [_sentence("t1", "تعلمت السدو", "voice-a")]
    found = problems(test, [], voices, TERMS)
    assert "voice voice-a is listed for both the test and the training set" in found


def test_a_sentence_without_a_distinctive_term_is_a_problem():
    test = [
        # An everyday word, and a distinctive term that still needs review.
        _sentence("t1", "اشتريت تمر", "voice-a"),
        _sentence("t2", "سمعنا رزيف", "voice-a"),
    ]
    assert problems(test, [], VOICES, TERMS) == [
        "test: t1 has no distinctive glossary term",
        "test: t2 has no distinctive glossary term",
    ]


def test_repeats_inside_one_set_are_problems():
    test = [
        _sentence("t1", "تعلمت السدو", "voice-a"),
        _sentence("t1", "السدو حرفة", "voice-a", "voice-a"),
        _sentence("t3", "تعلمت السدو", "voice-a"),
        _sentence("t4", "السدو زين"),
    ]
    assert problems(test, [], VOICES, TERMS) == [
        "test: id t1 is used twice",
        "test: t1 lists a voice twice",
        "test: t3 repeats the sentence of t1",
        "test: t4 has no voice",
    ]


def test_distinctive_in_counts_each_occurrence():
    assert distinctive_in("السدو والسدو والتمر", TERMS) == {"sadu": 2}


def test_a_malformed_manifest_line_names_the_line(tmp_path):
    (tmp_path / "test_manifest.jsonl").write_text(
        '{"id": "t1", "text": "x", "voices": ["v"]}\n{"id": "t2"}\n', encoding="utf-8"
    )
    with pytest.raises(ValueError, match="line 2 is malformed"):
        load_manifest(TEST, tmp_path)


# The check command.


def _copy_heritage(tmp_path):
    root = tmp_path / "heritage"
    root.mkdir()
    for path in HERITAGE_DIR.iterdir():
        if path.is_file():
            (root / path.name).write_bytes(path.read_bytes())
    return root


def test_check_command_passes_on_the_real_set(capsys):
    assert main(["check"]) == 0
    output = capsys.readouterr().out
    assert LABEL in output
    assert "test: 156 sentences, 156 clips, 2 voices" in output
    assert "train: 174 sentences, 522 clips, 10 voices" in output
    assert "No sentence and no voice is shared between the two sets." in output


def test_check_command_fails_when_the_frozen_test_manifest_is_edited(tmp_path, capsys):
    root = _copy_heritage(tmp_path)
    path = root / "test_manifest.jsonl"
    lines = path.read_text(encoding="utf-8").splitlines()
    path.write_text("\n".join(lines[:-1]) + "\n", encoding="utf-8")
    assert main(["check", "--heritage-dir", str(root)]) == 1
    assert "the test manifest differs from its frozen copy" in capsys.readouterr().out


def test_check_command_fails_when_a_test_sentence_is_copied_into_training(
    tmp_path, capsys
):
    root = _copy_heritage(tmp_path)
    first = json.loads(
        (root / "test_manifest.jsonl").read_text(encoding="utf-8").splitlines()[0]
    )
    stolen = {"id": "hr-999", "text": first["text"], "voices": ["ar-OM-AyshaNeural"]}
    with (root / "train_manifest.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(stolen, ensure_ascii=False) + "\n")
    assert main(["check", "--heritage-dir", str(root)]) == 1
    assert "ht-001 of the test set is also in the training set as hr-999" in (
        capsys.readouterr().out
    )
