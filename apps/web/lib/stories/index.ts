// The built-in stories: the sample clips with captions the live speech
// service wrote for them earlier. A story opens and plays at once from these
// saved captions and never wakes the speech model. See saved.json for where
// every line comes from.

import { SAMPLE_CLIPS, type SampleClip } from "@/lib/clip/samples";
import { findTermSpans } from "@/lib/glossary/match";
import saved from "./saved.json";

export type SavedSegment = {
  id: number;
  start: number;
  end: number;
  /** The caption line exactly as the speech model wrote it. */
  text: string;
  /** The English line the translation route wrote for it, if any. */
  en: string | null;
};

export type CaptionsOrigin = {
  /** The model id the speech service reported, for example version 0's. */
  model_id: string;
  /** A short plain name of that model, such as "version 0". */
  model_name: string;
  /** The model repo's commit the service had loaded, when it said. */
  model_revision?: string;
  /** The day the answer was saved, as YYYY-MM-DD. */
  written_on: string;
};

export type Story = SampleClip & {
  duration: number;
  captions: CaptionsOrigin;
  segments: SavedSegment[];
  /** Glossary ids of the heritage words in the captions, first heard first. */
  termIds: string[];
};

type SavedStory = {
  id: string;
  duration: number;
  captions: CaptionsOrigin;
  segments: SavedSegment[];
};

type SavedFile = {
  version: number;
  english_model: string;
  stories: SavedStory[];
};

const FILE = saved as SavedFile;

/** The model that wrote the saved English lines. */
export const SAVED_ENGLISH_MODEL = FILE.english_model;

/** Glossary ids found in one caption line, in reading order, once each. */
export function termIdsIn(text: string): string[] {
  return [...new Set(findTermSpans(text).map((span) => span.termId))];
}

/** Glossary ids heard over a list of lines, first heard first, once each. */
export function termIdsOf(segments: readonly { text: string }[]): string[] {
  return [...new Set(segments.flatMap((segment) => termIdsIn(segment.text)))];
}

function build(clip: SampleClip): Story | null {
  const data = FILE.stories.find((story) => story.id === clip.id);
  if (!data) return null;
  return { ...clip, duration: data.duration, captions: data.captions, segments: data.segments, termIds: termIdsOf(data.segments) };
}

/** Every story with saved captions, in the order of the sample list. */
export const STORIES: Story[] = SAMPLE_CLIPS.map(build).filter((story): story is Story => story !== null);

const BY_ID = new Map(STORIES.map((story) => [story.id, story]));

export function storyById(id: string): Story | undefined {
  return BY_ID.get(id);
}
