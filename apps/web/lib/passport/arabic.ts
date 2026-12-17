import arabicFile from "@rawi/glossary/explanations-ar";
import type { Strings } from "@/i18n/strings.en";

// The Arabic of each glossary explanation, from
// packages/glossary/explanations-ar.json. The English in the glossary stays
// the source: each Arabic text keeps the English it was translated from, and
// is shown only while that English is unchanged.

type Pair = { en: string; ar: string };

type ArabicEntry = {
  id: string;
  explanation: Pair;
  al_dhafra_connection: Pair;
};

const ENTRIES = new Map<string, ArabicEntry>(arabicFile.entries.map((entry) => [entry.id, entry]));

/** True until a native speaker has read and corrected the Arabic. */
const MACHINE_ONLY = !arabicFile.native_speaker_checked;

/** The English a word page starts from: a glossary term has these fields. */
export type EnglishTexts = {
  id: string;
  explanation_en: string;
  al_dhafra_connection: string;
};

export type WordTexts = {
  /** What the word means. */
  meaning: string;
  /** How the word ties to Al Dhafra. */
  connection: string;
  /** The language of meaning and connection. */
  lang: "en" | "ar";
  /**
   * The note to show under them: "machine" for Arabic no native speaker has
   * checked, "english" for English shown in Arabic mode, or null for none.
   */
  note: "machine" | "english" | null;
};

/**
 * A word's meaning and link to Al Dhafra in the app's language. In Arabic it
 * is the Arabic only while both of its English sources are unchanged;
 * otherwise the English, with a note that says so.
 */
export function wordTexts(term: EnglishTexts, lang: "en" | "ar"): WordTexts {
  if (lang === "ar") {
    const entry = ENTRIES.get(term.id);
    if (
      entry !== undefined &&
      entry.explanation.en === term.explanation_en &&
      entry.al_dhafra_connection.en === term.al_dhafra_connection
    ) {
      return {
        meaning: entry.explanation.ar,
        connection: entry.al_dhafra_connection.ar,
        lang: "ar",
        note: MACHINE_ONLY ? "machine" : null,
      };
    }
  }
  return {
    meaning: term.explanation_en,
    connection: term.al_dhafra_connection,
    lang: "en",
    note: lang === "ar" ? "english" : null,
  };
}

/** The sentence for a note from wordTexts, or null when there is none. */
export function wordNote(note: WordTexts["note"], t: Strings): string | null {
  if (note === "machine") return t.word.machineArabic;
  if (note === "english") return t.word.englishOnly;
  return null;
}
