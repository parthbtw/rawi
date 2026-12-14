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
  explanation: string;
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
      visit,
    });
  }
  return groups;
}
