// The Arabic text normaliser of the eval package (eval/src/rawi_eval/
// normalise.py), ported so the page finds heritage terms the same way the
// heritage term accuracy metric does. It also remembers where every kept
// character came from, so a match can be highlighted in the original text.
//
// The steps, in the same order as the Python version: Unicode NFKC, alef
// forms to bare alef, ta marbuta to ha, alef maqsura to ya, diacritics and
// tatweel removed, invisible format characters removed, punctuation and
// symbols to spaces, Arabic digits to ASCII digits, Latin letters to lower
// case, runs of whitespace collapsed.
//
// One difference: only Arabic-Indic and Eastern Arabic-Indic digits are
// converted. Digits of other scripts are left as they are.

const ALEF = 0x0627;
const HEH = 0x0647;
const YEH = 0x064a;
const TATWEEL = 0x0640;

const LETTER_MAP = new Map<number, number | null>([
  [0x0622, ALEF], // alef with madda above
  [0x0623, ALEF], // alef with hamza above
  [0x0625, ALEF], // alef with hamza below
  [0x0671, ALEF], // alef wasla
  [0x0629, HEH], // teh marbuta
  [0x0649, YEH], // alef maksura
  [TATWEEL, null],
]);

const MARK_OR_FORMAT = /^[\p{Mn}\p{Cf}]$/u;
const PUNCTUATION_OR_SYMBOL = /^[\p{P}\p{S}]$/u;
const WHITESPACE = /^\s$/u;
const COMBINING_MARK = /^\p{M}$/u;

function asciiDigit(codePoint: number): string | null {
  if (codePoint >= 0x0660 && codePoint <= 0x0669) {
    return String(codePoint - 0x0660);
  }
  if (codePoint >= 0x06f0 && codePoint <= 0x06f9) {
    return String(codePoint - 0x06f0);
  }
  return null;
}

// True for characters the normaliser drops: marks, format characters and
// tatweel.
export function isDropped(char: string): boolean {
  return char.codePointAt(0) === TATWEEL || MARK_OR_FORMAT.test(char);
}

export type NormalisedText = {
  // The canonical form used for matching.
  text: string;
  // For each UTF-16 unit of `text`, the index in the original string of the
  // character it came from.
  sources: number[];
};

export function normaliseWithSources(original: string): NormalisedText {
  const units: string[] = [];
  const sources: number[] = [];
  let pendingSpace = false;

  const push = (value: string, source: number) => {
    if (WHITESPACE.test(value)) {
      pendingSpace = units.length > 0;
      return;
    }
    if (pendingSpace) {
      units.push(" ");
      sources.push(source);
      pendingSpace = false;
    }
    for (let i = 0; i < value.length; i += 1) {
      units.push(value[i]);
      sources.push(source);
    }
  };

  let index = 0;
  while (index < original.length) {
    // Take a character together with the combining marks after it, so NFKC
    // can compose them as it does on a whole string. Waw followed by a
    // combining hamza, for example, becomes the single letter waw with hamza.
    let cluster = String.fromCodePoint(original.codePointAt(index) as number);
    while (index + cluster.length < original.length) {
      const next = String.fromCodePoint(
        original.codePointAt(index + cluster.length) as number,
      );
      if (!COMBINING_MARK.test(next)) break;
      cluster += next;
    }
    for (const part of cluster.normalize("NFKC")) {
      const partCode = part.codePointAt(0) as number;
      const mapped = LETTER_MAP.has(partCode)
        ? LETTER_MAP.get(partCode)
        : partCode;
      if (mapped === null || mapped === undefined) continue;
      const value = String.fromCodePoint(mapped);
      if (MARK_OR_FORMAT.test(value)) continue;
      if (PUNCTUATION_OR_SYMBOL.test(value)) {
        push(" ", index);
        continue;
      }
      push(asciiDigit(mapped) ?? value.toLowerCase(), index);
    }
    index += cluster.length;
  }

  return { text: units.join(""), sources };
}

export function normalise(original: string): string {
  return normaliseWithSources(original).text;
}
