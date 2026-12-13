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

// Places: every glossary term has one Al Dhafra place. The ids, names and
// counts below are copied from packages/glossary (glossary.json and
// events.json) in the glossary thread's open pull request, so the specimen
// shows real numbers today. Once that pull request is merged, read them with
// visitFor() from lib/passport/visit.ts instead of this copy.
export type PlaceRow = { id: string; name: string; nameAr: string; terms: number };

export const PLACES: PlaceRow[] = [
  { id: "madinat-zayed", name: "Madinat Zayed", nameAr: "\u0645\u062f\u064a\u0646\u0629 \u0632\u0627\u064a\u062f", terms: 55 },
  { id: "liwa", name: "Liwa", nameAr: "\u0644\u064a\u0648\u0627", terms: 47 },
  { id: "dalma", name: "Dalma Island", nameAr: "\u062c\u0632\u064a\u0631\u0629 \u062f\u0644\u0645\u0627", terms: 20 },
  { id: "al-dhafra-racetrack", name: "Al Dhafra Racetrack", nameAr: "\u0645\u064a\u062f\u0627\u0646 \u0627\u0644\u0638\u0641\u0631\u0629", terms: 5 },
  { id: "al-sila", name: "Al Sila", nameAr: "\u0627\u0644\u0633\u0644\u0639", terms: 3 },
  { id: "al-dhafra-region", name: "Al Dhafra Region", nameAr: "\u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0638\u0641\u0631\u0629", terms: 3 },
  { id: "ghayathi", name: "Ghayathi", nameAr: "\u063a\u064a\u0627\u062b\u064a", terms: 2 },
  { id: "tal-moreeb", name: "Tal Moreeb", nameAr: "\u062a\u0644 \u0645\u0631\u0639\u0628", terms: 2 },
  { id: "sir-bani-yas", name: "Sir Bani Yas", nameAr: "\u0635\u064a\u0631 \u0628\u0646\u064a \u064a\u0627\u0633", terms: 1 },
];

export const WORDS = GLOSSARY_TERMS;
