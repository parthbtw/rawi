// Phrase of the day: one heritage word a day at the top of Home, the same on
// every phone on the same day in the UAE. The phone works the word out from
// the date in the UAE and a fixed order, so nothing is asked of a server, a
// database or the speech model, and it works offline.

import { GLOSSARY_TERMS, type GlossaryTerm, termById } from "@/lib/glossary/terms";
import { type SavedSegment, STORIES, type Story, termIdsIn } from "@/lib/stories";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The UAE keeps UTC+4 all year, with no daylight saving. */
export const UAE_OFFSET_MS = 4 * HOUR_MS;

/** The date in the UAE at a moment, as whole days since 1 January 1970. */
export function uaeDay(nowMs: number): number {
  return Math.floor((nowMs + UAE_OFFSET_MS) / DAY_MS);
}

/** Milliseconds from a moment to the next midnight in the UAE. */
export function msToNextUaeMidnight(nowMs: number): number {
  return (uaeDay(nowMs) + 1) * DAY_MS - UAE_OFFSET_MS - nowMs;
}

/** Friday 18 December 2026 in the UAE: the first day of the order. */
export const FIRST_DAY = uaeDay(Date.UTC(2026, 11, 18) - UAE_OFFSET_MS);

/**
 * The first nine days, chosen by hand. Words with a clear Al Dhafra link
 * before judging, the three words that a saved story says on the judging
 * days (21 to 23 December), and Liwa's best known date on the Liwa demo day
 * (26 December).
 */
export const OPENING = [
  "mazayna",
  "saqqar",
  "shir-nabati",
  "bisht",
  "saloona",
  "kanaad",
  "hijin",
  "taghrooda",
  "dabbas",
] as const;

// Words still being checked stay out of the order; they keep their place
// everywhere else in the app.
function checked(term: GlossaryTerm | undefined): term is GlossaryTerm {
  return term !== undefined && term.status === "verified";
}

const OPENING_IDS: ReadonlySet<string> = new Set(OPENING);

/**
 * Every word of the order: the opening days, then the other checked words
 * in glossary order. After the last one the order starts again.
 */
export const DAILY_ORDER: readonly GlossaryTerm[] = [
  ...OPENING.map((id) => termById(id)).filter(checked),
  ...GLOSSARY_TERMS.filter((term) => checked(term) && !OPENING_IDS.has(term.id)),
];

/** The word of a day in the UAE, a day number from uaeDay. */
export function dailyWord(day: number): GlossaryTerm {
  const count = DAILY_ORDER.length;
  const index = (((day - FIRST_DAY) % count) + count) % count;
  return DAILY_ORDER[index];
}

export type StoryMoment = {
  story: Story;
  /** The line that says the word, with its start and end in seconds. */
  segment: SavedSegment;
};

/**
 * The first line that says a word in one of the given stories, or null.
 * Only computer voiced stories count: the card says the sound is a computer
 * voice, and a story of real speech would need its own credit first.
 */
export function lineSaying(termId: string, stories: readonly Story[]): StoryMoment | null {
  for (const story of stories) {
    if (story.source !== "synthetic") continue;
    const segment = story.segments.find(
      (line) => line.end > line.start && termIdsIn(line.text).includes(termId),
    );
    if (segment) return { story, segment };
  }
  return null;
}

const MOMENTS = new Map<string, StoryMoment | null>();

/**
 * The line of a saved story that says a word, with its times, or null when
 * no saved story says it. Only that line is ever played: no sound is made up
 * for a word and the speech model is never woken for it.
 */
export function storyMoment(termId: string): StoryMoment | null {
  const known = MOMENTS.get(termId);
  if (known !== undefined) return known;
  const found = lineSaying(termId, STORIES);
  MOMENTS.set(termId, found);
  return found;
}
