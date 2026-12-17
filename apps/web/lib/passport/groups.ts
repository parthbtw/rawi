import schema from "@rawi/glossary/schema";
import { GLOSSARY_TERMS, termById } from "@/lib/glossary/terms";
import type { CollectedWord, Passport } from "@/lib/passport/store";
import { visitFor, type Visit } from "@/lib/passport/visit";

// The nine glossary categories, in the order the glossary schema lists them.
export const CATEGORY_IDS: readonly string[] =
  schema.$defs.term.properties.category.enum;

export type PassportWord = CollectedWord & {
  term: string;
  transliteration: string;
  // What the word means, in English. lib/passport/arabic gives the Arabic.
  explanation: string;
  // How the word ties to Al Dhafra, in English.
  connection: string;
  // "verified", or "needs_review" while its explanation is being checked.
  status: string;
  visit: Visit;
};

export type PassportGroup = {
  category: string;
  // How many glossary words the category has, collected or not.
  total: number;
  // The words collected in this category, in the order they were heard.
  words: PassportWord[];
};

const TOTALS = new Map<string, number>(
  CATEGORY_IDS.map((category) => [
    category,
    GLOSSARY_TERMS.filter((term) => term.category === category).length,
  ]),
);

// How to say a word without the note some entries add in brackets, for
// example "haqayiq" for "haqayiq (singular haqqa)". For rows and the share
// picture; the word sheet shows the whole text.
export function shortTransliteration(text: string): string {
  return text.replace(/\s*\([^)]*\)\s*$/, "");
}

// All nine categories, each with the words collected in it. Categories with
// no word yet are included, so a screen can show what is left to find.
export function passportGroups(passport: Passport): PassportGroup[] {
  const groups = CATEGORY_IDS.map((category) => ({
    category,
    total: TOTALS.get(category) ?? 0,
    words: [] as PassportWord[],
  }));
  const byCategory = new Map(groups.map((group) => [group.category, group]));
  for (const word of passport.words) {
    const term = termById(word.id);
    const visit = visitFor(word.id);
    const group = term ? byCategory.get(term.category) : undefined;
    if (term === undefined || visit === undefined || group === undefined) {
      continue;
    }
    group.words.push({
      ...word,
      term: term.term,
      transliteration: term.transliteration,
      explanation: term.explanation_en,
      connection: term.al_dhafra_connection,
      status: term.status,
      visit,
    });
  }
  return groups;
}

/** The most new stamps the passport shows at once. */
export const STAMPS_SHOWN = 6;

// Resting angles of the stamps in turn, so neighbours never sit alike.
const STAMP_ANGLES = [-4, 3, -2, 4, -3, 2];

/** A word pressed into the passport as a stamp, at its resting angle. */
export type Stamp = { word: PassportWord; angle: number };

/**
 * The words not seen in the passport before, in the order first heard: the
 * latest `max` of them, so a first visit with many words stays short. A
 * word's angle comes from its place among all the new words, which only
 * grows at the end, so a stamp keeps its angle while others arrive.
 */
export function newStamps(
  groups: readonly PassportGroup[],
  seen: ReadonlySet<string>,
  max = STAMPS_SHOWN,
): Stamp[] {
  const fresh = groups
    .flatMap((group) => group.words)
    .filter((word) => !seen.has(word.id))
    .sort((a, b) => a.firstHeard.localeCompare(b.firstHeard))
    .map((word, index) => ({ word, angle: STAMP_ANGLES[index % STAMP_ANGLES.length] }));
  return fresh.slice(Math.max(0, fresh.length - max));
}
