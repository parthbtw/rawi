// Real content for the Home specimen: the glossary, the saved stories that
// play without waking the speech model, and the places the glossary names.
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { SAMPLE_CLIPS } from "@/lib/clip/samples";

export type StoryRow = {
  id: string;
  title: string;
  source: "synthetic" | "mixat";
  seconds: number;
  heritageWords: number;
};

// Lengths are those of the stored clips; heritage word counts come from the
// saved captions (only the synthetic heritage clip holds glossary terms).
const LENGTHS: Record<string, number> = {
  "heritage-2": 10.43,
  "mixat-test-00564": 11.8,
  "mixat-test-00565": 11.73,
  "mixat-test-01490": 9.59,
  "mixat-test-00767": 10.39,
};
const HERITAGE_WORDS: Record<string, number> = { "heritage-2": 3 };

export const STORIES: StoryRow[] = SAMPLE_CLIPS.map((clip) => ({
  id: clip.id,
  title: clip.title,
  source: clip.source,
  seconds: LENGTHS[clip.id] ?? 0,
  heritageWords: HERITAGE_WORDS[clip.id] ?? 0,
}));

// Al Dhafra places named in the glossary's notes. The glossary thread is
// adding a place field; this list stands in until then. Each key names the
// place in i18n (placeNames); the English name finds it in the notes.
export const PLACES = [
  { key: "liwa", name: "Liwa" },
  { key: "dalma", name: "Dalma" },
  { key: "alSila", name: "Al Sila" },
  { key: "madinatZayed", name: "Madinat Zayed" },
  { key: "moreeb", name: "Moreeb" },
  { key: "ghayathi", name: "Ghayathi" },
  { key: "alMirfa", name: "Al Mirfa" },
  { key: "qasrAlSarab", name: "Qasr Al Sarab" },
  { key: "sirBaniYas", name: "Sir Bani Yas" },
] as const;

export type PlaceKey = (typeof PLACES)[number]["key"];

export function placeTermCount(place: string): number {
  const pattern = new RegExp(`\\b${place}\\b`);
  return GLOSSARY_TERMS.filter((term) => pattern.test(term.al_dhafra_connection)).length;
}

export const WORDS = GLOSSARY_TERMS;
