import { normalise } from "@/lib/arabic/normalise";
import { GLOSSARY_TERMS, type GlossaryTerm } from "@/lib/glossary/terms";
import { STORIES, type Story } from "@/lib/stories";
import { type AppPlace, PLACES } from "./places";

// Search over what Rawi already holds on the phone: heritage words, saved
// stories and places. Arabic is compared after the same normalisation the
// captions use, so hamza and taa marbuta spellings find each other.

export type SearchResults = {
  words: GlossaryTerm[];
  stories: Story[];
  places: AppPlace[];
};

const ARABIC = /[؀-ۿ]/;

function latin(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function arabic(text: string): string {
  return normalise(text);
}

/** How well a word matches: lower is better, null for no match. */
function wordRank(term: GlossaryTerm, query: string, isArabic: boolean): number | null {
  if (isArabic) {
    const q = arabic(query);
    if (!q) return null;
    const forms = [term.term, ...term.variants].map(arabic);
    if (forms.some((form) => form === q)) return 0;
    if (forms.some((form) => form.startsWith(q))) return 1;
    if (forms.some((form) => form.includes(q))) return 2;
    if (arabic(term.al_dhafra_connection).includes(q)) return 4;
    return null;
  }
  const q = latin(query);
  if (!q) return null;
  const name = latin(term.transliteration);
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  if (` ${latin(term.explanation_en)} `.includes(` ${q}`)) return 3;
  if (` ${latin(term.al_dhafra_connection)} `.includes(` ${q}`)) return 4;
  return null;
}

/** Words, stories and places that match the query, best first. */
export function search(query: string, storyTitles: Record<string, string> = {}): SearchResults {
  const trimmed = query.trim();
  if (!trimmed) return { words: [], stories: [], places: [] };
  const isArabic = ARABIC.test(trimmed);
  const q = isArabic ? arabic(trimmed) : latin(trimmed);
  if (!q) return { words: [], stories: [], places: [] };

  const words = GLOSSARY_TERMS.flatMap((term) => {
    const rank = wordRank(term, trimmed, isArabic);
    return rank === null ? [] : [{ term, rank }];
  })
    .sort((a, b) => a.rank - b.rank || a.term.transliteration.localeCompare(b.term.transliteration))
    .map((entry) => entry.term);

  const stories = STORIES.filter((story) => {
    if (isArabic) {
      // On Arabic pages the titles shown are Arabic, so a title finds its story too.
      const title = storyTitles[story.id];
      if (title && arabic(title).includes(q)) return true;
      return story.segments.some((segment) => arabic(segment.text).includes(q));
    }
    const titles = [story.title, storyTitles[story.id] ?? ""].map(latin);
    if (titles.some((title) => title.includes(q))) return true;
    return story.segments.some((segment) => segment.en && ` ${latin(segment.en)} `.includes(` ${q}`));
  });

  const places = PLACES.filter((place) =>
    isArabic ? arabic(place.nameAr).includes(q) : latin(place.name).includes(q),
  );

  return { words, stories, places };
}
