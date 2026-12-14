// Builds a story's saved captions from one answer of the live speech
// service, for scripts/save-stories.mjs. Plain functions only, with no
// imports that run code, so the script can load this file with Node's
// built in TypeScript support.

import type { CaptionsOrigin, SavedSegment } from "./index";

/** The general model that ran before Rawi's fine-tuning. */
export const VERSION_ZERO_ID = "CohereLabs/cohere-transcribe-2.0";

/** Rawi's fine-tuned model, live since 13 December 2026. */
export const FINE_TUNED_ID = "parthbtw/rawi-emirati-asr";

export type ServiceHealth = {
  model_id: string;
  model_revision: string | null;
};

/** The answer of POST /transcribe, as docs/contract.md section 1.2 gives it. */
export type TranscribeAnswer = {
  model_id: string;
  duration: number;
  segments: { id: number; start: number; end: number; text: string }[];
};

export type SavedStoryData = {
  id: string;
  duration: number;
  captions: CaptionsOrigin;
  segments: SavedSegment[];
};

/** A short plain name for the model that wrote the captions. */
export function modelNameFor(modelId: string): string {
  if (modelId === VERSION_ZERO_ID) return "version 0";
  if (modelId === FINE_TUNED_ID) return "fine-tuned";
  return modelId;
}

/** Why an answer cannot be saved, or null when it can. */
export function answerProblem(answer: TranscribeAnswer, health: ServiceHealth): string | null {
  if (answer.model_id === "stub") return "the speech service answered with the stub, not a real model";
  if (answer.model_id !== health.model_id) return `the answer names ${answer.model_id} but /health names ${health.model_id}`;
  if (!(answer.duration > 0)) return "the answer has no duration";
  if (answer.segments.length === 0) return "the answer has no caption lines";
  let previousEnd = 0;
  for (const [index, segment] of answer.segments.entries()) {
    if (segment.id !== index) return `line ${index} has id ${segment.id}`;
    if (!segment.text.trim()) return `line ${index} is empty`;
    if (!(segment.end > segment.start)) return `line ${index} ends before it starts`;
    if (segment.start < previousEnd) return `line ${index} starts before the line before it ends`;
    previousEnd = segment.end;
  }
  return null;
}

/**
 * The story as it will be saved: the answer's lines unchanged, each with the
 * English line stored for that exact caption text (lib/translate/seed.json),
 * and the lines that have no stored English yet.
 */
export function refreshStory(
  id: string,
  answer: TranscribeAnswer,
  health: ServiceHealth,
  english: Readonly<Record<string, string>>,
  day: string,
): { story: SavedStoryData; missingEnglish: string[] } {
  const missingEnglish: string[] = [];
  const segments = answer.segments.map((segment) => {
    const en = english[segment.text] ?? null;
    if (en === null) missingEnglish.push(segment.text);
    return { id: segment.id, start: segment.start, end: segment.end, text: segment.text, en };
  });
  const captions: CaptionsOrigin = {
    model_id: answer.model_id,
    model_name: modelNameFor(answer.model_id),
    written_on: day,
    ...(health.model_revision ? { model_revision: health.model_revision } : {}),
  };
  return { story: { id, duration: answer.duration, captions, segments }, missingEnglish };
}
