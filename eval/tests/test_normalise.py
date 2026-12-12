import pytest

from rawi_eval import join_standalone_and, normalise, normalise_and_joined

EM_DASH = "\N{EM DASH}"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # alef with hamza above, hamza below, madda and wasla
        ("أحمد إبراهيم آمن ٱسم", "احمد ابراهيم امن اسم"),
        # ta marbuta
        ("مزاينة القهوة", "مزاينه القهوه"),
        # alef maqsura
        ("مستشفى على", "مستشفي علي"),
        # harakat, shadda and tanween
        ("مُحَمَّدٌ", "محمد"),
        # superscript alef
        ("هٰذا", "هذا"),
        # tatweel
        ("جمـــيل", "جميل"),
        # Arabic and Latin punctuation
        ("مرحبا، كيف الحال؟ بخير!", "مرحبا كيف الحال بخير"),
        ("قال: «نعم»؛ ثم (سكت).", "قال نعم ثم سكت"),
        (f"الظفرة{EM_DASH}أبوظبي", "الظفره ابوظبي"),
        # Arabic-Indic digits
        ("٣ نوق و١٥ صقر", "3 نوق و15 صقر"),
        # code-switched Latin words
        ("OK يا Parth", "ok يا parth"),
        # whitespace
        ("  سلام \t عليكم \n ", "سلام عليكم"),
    ],
)
def test_normalise_rules(raw, expected):
    assert normalise(raw) == expected


def test_presentation_forms_are_folded():
    lam_alef_ligature = "\N{ARABIC LIGATURE LAM WITH ALEF ISOLATED FORM}"
    assert normalise(lam_alef_ligature) == "لا"


def test_invisible_format_characters_are_removed():
    rlm = "\N{RIGHT-TO-LEFT MARK}"
    lrm = "\N{LEFT-TO-RIGHT MARK}"
    zwj = "\N{ZERO WIDTH JOINER}"
    assert normalise(f"{rlm}مرحبا{lrm} {zwj}سلام") == "مرحبا سلام"


def test_decomposed_hamza_is_treated_like_the_composed_letter():
    decomposed = "ا" + "\N{ARABIC HAMZA ABOVE}" + "حمد"
    assert normalise(decomposed) == normalise("أحمد") == "احمد"


@pytest.mark.parametrize("word", ["مؤمن", "شيء", "بئر"])
def test_other_hamza_forms_are_left_alone(word):
    assert normalise(word) == word


@pytest.mark.parametrize("raw", ["", "   ", "،؟!...", EM_DASH])
def test_text_without_letters_becomes_empty(raw):
    assert normalise(raw) == ""


def test_normalise_is_idempotent():
    raw = f"قالَ: «أهلاً بِكُم في مَزاينة الظَّفرة»، ٣ مرّات {EM_DASH} OK!"
    once = normalise(raw)
    assert normalise(once) == once


def test_spelling_differences_the_rules_cover_compare_equal():
    assert normalise("إلى المدرسةِ") == normalise("الي المدرسه")


@pytest.mark.parametrize(
    ("text", "joined"),
    [
        ("راح و اشترى تمر", "راح واشترى تمر"),
        ("و راح", "وراح"),
        # Already attached, and a word that merely starts with waw: unchanged.
        ("وراح وين", "وراح وين"),
        # Nothing follows the last waw, so it stays a word.
        ("راح و", "راح و"),
        ("راح و و اشترى", "راح وواشترى"),
        ("و", "و"),
        ("", ""),
    ],
)
def test_join_standalone_and(text, joined):
    assert join_standalone_and(text) == joined


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # The waw is found after diacritics and punctuation are gone.
        ("كلّ سنة وَ انتو طيبين.", "كل سنه وانتو طيبين"),
        ("العيش، و الملح", "العيش والملح"),
        # Other one letter words are left alone.
        ("ف راح ب السياره", "ف راح ب السياره"),
        ("i love وايد", "i love وايد"),
    ],
)
def test_normalise_and_joined(raw, expected):
    assert normalise_and_joined(raw) == expected
    # Joining again changes nothing.
    assert normalise_and_joined(expected) == expected
