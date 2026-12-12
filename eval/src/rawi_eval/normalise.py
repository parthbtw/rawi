"""Arabic text normaliser applied to references and model output before scoring.

The steps, in order:

1. Unicode NFKC, which folds presentation forms and ligatures into plain letters.
2. Alef forms (madda, hamza above, hamza below, wasla) become bare alef.
3. Ta marbuta becomes ha.
4. Alef maqsura becomes ya.
5. Diacritics are removed (every nonspacing mark, which covers the harakat,
   shadda, sukun, superscript alef and Quranic annotation marks).
6. Tatweel is removed.
7. Invisible format characters (bidi marks, zero width joiners) are removed.
8. Punctuation and symbols become spaces.
9. Arabic-Indic and other Unicode digits become ASCII digits.
10. Latin letters are lowercased, for code-switched words.
11. Runs of whitespace collapse to one space and the ends are trimmed.

Hamza on waw or ya and the standalone hamza are left alone on purpose.

`normalise_and_joined` adds one step for metric version 3: a waw that stands
alone, the word for "and", is attached to the word after it. Some references
write it apart and most models attach it. Both spellings say the same thing,
so the step is applied to references and model output alike.
"""

from __future__ import annotations

import unicodedata

ALEF = "\N{ARABIC LETTER ALEF}"
WAW = "\N{ARABIC LETTER WAW}"
HEH = "\N{ARABIC LETTER HEH}"
YEH = "\N{ARABIC LETTER YEH}"

_LETTER_MAP = str.maketrans(
    {
        "\N{ARABIC LETTER ALEF WITH MADDA ABOVE}": ALEF,
        "\N{ARABIC LETTER ALEF WITH HAMZA ABOVE}": ALEF,
        "\N{ARABIC LETTER ALEF WITH HAMZA BELOW}": ALEF,
        "\N{ARABIC LETTER ALEF WASLA}": ALEF,
        "\N{ARABIC LETTER TEH MARBUTA}": HEH,
        "\N{ARABIC LETTER ALEF MAKSURA}": YEH,
        "\N{ARABIC TATWEEL}": None,
    }
)


def _map_character(char: str) -> str:
    category = unicodedata.category(char)
    if category == "Mn" or category == "Cf":
        return ""
    if category[0] in "PS":
        return " "
    if category == "Nd":
        return str(unicodedata.digit(char))
    return char


def normalise(text: str) -> str:
    """Return `text` in the canonical form used for scoring."""
    text = unicodedata.normalize("NFKC", text)
    text = text.translate(_LETTER_MAP)
    text = "".join(_map_character(char) for char in text)
    text = text.lower()
    return " ".join(text.split())


def join_standalone_and(text: str) -> str:
    """Attach each waw that stands alone to the word that follows it.

    `text` must already be normalised. A waw at the very end has no word to
    join and is left as it is.
    """
    words = text.split()
    joined: list[str] = []
    carried = ""
    for position, word in enumerate(words):
        if word == WAW and position + 1 < len(words):
            carried += WAW
            continue
        joined.append(carried + word)
        carried = ""
    return " ".join(joined)


def normalise_and_joined(text: str) -> str:
    """`normalise`, then every standalone "and" joined to the next word."""
    return join_standalone_and(normalise(text))
