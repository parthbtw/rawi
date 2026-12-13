// The captions of the listener study: for every study clip, what each model
// wrote and its English line. The data is in captions.json, made by
// tools/captions.mjs from the saved transcripts of the benchmark runs and
// from one fixed batch of the app's own translation route.
//
// This file imports nothing from the app, so the command line tool can load
// it with plain Node.

export type ModelCaption = {
  /** The model's transcript of the whole clip, exactly as saved. */
  arabic: string;
  /** Its English line from the translation batch; null until the batch runs. */
  english: string | null;
};

export type CaptionSource = {
  /** The model id the transcripts were saved with. */
  modelId: string;
  /** The exact weights revision, for a fine-tuned model; null otherwise. */
  revision: string | null;
  /** Which run wrote the transcripts. */
  run: string;
  /** Where the transcripts are kept. */
  file: string;
};

export type Translation = {
  route: string;
  /** The model the route named in its answers. */
  model: string;
  translatedAt: string;
  requests: number;
};

export type StudyCaptions = {
  about: string;
  sources: Record<string, CaptionSource>;
  /** By clip id, then by model key. */
  clips: Record<string, Record<string, ModelCaption>>;
  translation: Translation | null;
  practice: { clip: string; arabic: string; english: string; source: string };
};

/** One request of the batch: one clip, one model, the whole clip as one line. */
export type BatchRequest = {
  clip: string;
  model: string;
  body: { lines: { id: number; text: string }[] };
};

const EM_DASH = String.fromCharCode(0x2014);
const CURLY_DOUBLE = new RegExp(`[${String.fromCharCode(0x201c)}${String.fromCharCode(0x201d)}]`, "g");
const CURLY_SINGLE = new RegExp(`[${String.fromCharCode(0x2018)}${String.fromCharCode(0x2019)}]`, "g");

/** Spaces made single and the ends trimmed. Nothing else in the Arabic changes. */
export function tidyArabic(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The only changes made to an English line after the batch, the same for
 * every model: an em dash becomes a comma, curly quotes become straight
 * quotes, and spaces are made single.
 */
export function tidyEnglish(text: string): string {
  return text
    .replace(new RegExp(`\\s*${EM_DASH}\\s*`, "g"), ", ")
    .replace(CURLY_DOUBLE, '"')
    .replace(CURLY_SINGLE, "'")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .trim();
}

/** Every request of the batch, in a fixed order: clip by clip, model by model. */
export function batchRequests(captions: StudyCaptions, models: readonly string[]): BatchRequest[] {
  const requests: BatchRequest[] = [];
  for (const [clip, byModel] of Object.entries(captions.clips)) {
    for (const model of models) {
      const caption = byModel[model];
      if (!caption) throw new Error(`${clip} has no transcript of ${model}.`);
      requests.push({ clip, model, body: { lines: [{ id: 0, text: caption.arabic }] } });
    }
  }
  return requests;
}

/** Clip and model pairs that still have no English line. */
export function missingEnglish(captions: StudyCaptions, models: readonly string[]): string[] {
  const missing: string[] = [];
  for (const [clip, byModel] of Object.entries(captions.clips)) {
    for (const model of models) {
      if (!byModel[model] || byModel[model].english === null || byModel[model].english === "") {
        missing.push(`${clip} ${model}`);
      }
    }
  }
  return missing;
}

/** The caption a study clip is shown with, or null if it is not ready. */
export function captionFor(
  captions: StudyCaptions,
  clip: string,
  model: string,
): { arabic: string; english: string } | null {
  const caption = captions.clips[clip]?.[model];
  if (!caption || !caption.english) return null;
  return { arabic: caption.arabic, english: caption.english };
}
