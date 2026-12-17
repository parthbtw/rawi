import { currentConsentVersion } from "@/lib/voicecard/consent";
import {
  CARD_SAMPLE_RATE,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  MAX_NAME_CHARS,
  MAX_OFFER_CHARS,
  MAX_PLACE_CHARS,
  MIN_AUDIO_SECONDS,
} from "@/lib/voicecard/limits";
import { type WovenPattern, wovenPattern } from "@/lib/voicecard/pattern";
import type { CardKind, ConsentLanguage, CreateCardRequest } from "@/lib/voicecard/types";
import { cleanText, parseCardLines, parseCreateRequest } from "@/lib/voicecard/validate";
import { WavError, parseWav } from "@/lib/voicecard/wav";
import { normaliseWhatsAppNumber } from "@/lib/voicecard/whatsapp";

// Turns what the card recorder heard into a card the person can check, fix
// and publish. The recorder is the live captions engine in lib/live, run
// with `keepAudio: true` and `maxSeconds: 60`: its stop() gives the caption
// lines and the recording as a 16 kHz mono WAV.

// A caption line as the live engine hands it out.
export type HeardLine = { id: number; start: number; end: number; text: string };

export type DraftLine = {
  id: number;
  start: number;
  end: number;
  // What the model wrote. The person's fix goes in `text`.
  modelText: string;
  text: string;
};

export type CardDraft = {
  wav: Blob;
  duration: number;
  pattern: WovenPattern;
  modelId: string;
  lines: DraftLine[];
};

export type DraftProblem =
  | "no_recording"
  | "unreadable"
  | "wrong_format"
  | "too_short"
  | "too_long"
  | "too_large"
  | "no_words";

export type DraftResult = { ok: true; draft: CardDraft } | { ok: false; problem: DraftProblem };

const round3 = (value: number) => Math.round(value * 1000) / 1000;

export async function buildDraft(input: {
  lines: readonly HeardLine[];
  audio: Blob | null;
  modelId: string | null;
}): Promise<DraftResult> {
  if (input.audio === null) return { ok: false, problem: "no_recording" };
  if (input.audio.size > MAX_AUDIO_BYTES) return { ok: false, problem: "too_large" };
  let samples: Int16Array;
  try {
    const audio = parseWav(new Uint8Array(await input.audio.arrayBuffer()));
    if (audio.sampleRate !== CARD_SAMPLE_RATE || audio.channels !== 1) {
      return { ok: false, problem: "wrong_format" };
    }
    samples = audio.samples;
  } catch (error) {
    if (error instanceof WavError) return { ok: false, problem: "unreadable" };
    throw error;
  }
  const duration = samples.length / CARD_SAMPLE_RATE;
  if (duration < MIN_AUDIO_SECONDS) return { ok: false, problem: "too_short" };
  if (duration > MAX_AUDIO_SECONDS) return { ok: false, problem: "too_long" };

  // Lines in time order, inside the recording, without empty ones. Times
  // are kept to the millisecond, as the server stores them.
  const lines: DraftLine[] = [];
  let previousEnd = 0;
  for (const line of [...input.lines].sort((a, b) => a.start - b.start)) {
    const text = cleanText(line.text);
    const start = round3(Math.max(previousEnd, Math.min(line.start, duration)));
    const end = round3(Math.min(Math.max(line.end, start), duration));
    if (text === "" || end <= start) continue;
    lines.push({ id: line.id, start, end, modelText: text, text });
    previousEnd = end;
  }
  if (lines.length === 0) return { ok: false, problem: "no_words" };

  return {
    ok: true,
    draft: {
      wav: input.audio,
      duration,
      // The same numbers the server weaves from the uploaded file.
      pattern: wovenPattern(samples, CARD_SAMPLE_RATE),
      modelId: input.modelId?.trim() || "unknown",
      lines,
    },
  };
}

// The person's fix to one line. An empty text is kept empty here, and the
// line is left out when the card is published.
export function fixLine(draft: CardDraft, id: number, text: string): CardDraft {
  return {
    ...draft,
    lines: draft.lines.map((line) => (line.id === id ? { ...line, text } : line)),
  };
}

export function editedLineIds(draft: CardDraft): number[] {
  return draft.lines
    .filter((line) => cleanText(line.text) !== line.modelText)
    .map((line) => line.id);
}

export type CardDetails = {
  kind: CardKind;
  // The speaker's name, or on a stall card the business or stall name.
  speakerName: string;
  // What a stall sells or makes. Not sent for a person card.
  offer: string;
  place: string;
  whatsapp: string;
  // The language the consent text was shown in.
  consentLanguage: ConsentLanguage;
  // True only once the person has ticked "I agree" under the consent text.
  agreed: boolean;
};

// The body of POST /api/cards. Null until the person has agreed to the
// consent text, so nothing with their voice or name can be sent before. A
// person card is sent as it was before stall cards, without kind or offer;
// a stall card names its kind, what it sells and the stall consent text.
export function toCreateRequest(draft: CardDraft, details: CardDetails): CreateCardRequest | null {
  if (details.agreed !== true) return null;
  const stall = details.kind === "stall" ? { kind: "stall" as const, offer: details.offer } : {};
  return {
    consent: {
      given: true,
      version: currentConsentVersion(details.kind),
      language: details.consentLanguage,
    },
    ...stall,
    speaker_name: details.speakerName,
    place: details.place,
    whatsapp: details.whatsapp.trim() === "" ? null : details.whatsapp,
    model_id: draft.modelId,
    lines: requestLines(draft),
  };
}

// The lines as the card form sends them: the person's fixes, without the
// lines they emptied.
function requestLines(draft: CardDraft): CreateCardRequest["lines"] {
  return draft.lines
    .filter((line) => cleanText(line.text) !== "")
    .map((line) => ({
      id: line.id,
      start: line.start,
      end: line.end,
      text_ar: line.text,
      model_text_ar: line.modelText,
    }));
}

// Whether the lines, as the person fixed them, pass the server's own rules:
// at least one line keeps its words, and no line, nor the card, is longer
// than the server takes. Until they do, the maker does not go on.
export function linesReady(draft: CardDraft): boolean {
  return parseCardLines(requestLines(draft)).ok;
}

// What the details form should point out, field by field, with the same
// rules the server uses. Empty when the form is ready.
export type DetailsProblems = {
  name?: "missing" | "too_long";
  offer?: "missing" | "too_long";
  place?: "missing" | "too_long";
  whatsapp?: "invalid";
};

export function detailsProblems(
  details: Pick<CardDetails, "kind" | "speakerName" | "offer" | "place" | "whatsapp">,
): DetailsProblems {
  const problems: DetailsProblems = {};
  const name = cleanText(details.speakerName);
  if (name === "") problems.name = "missing";
  else if ([...name].length > MAX_NAME_CHARS) problems.name = "too_long";
  if (details.kind === "stall") {
    const offer = cleanText(details.offer);
    if (offer === "") problems.offer = "missing";
    else if ([...offer].length > MAX_OFFER_CHARS) problems.offer = "too_long";
  }
  const place = cleanText(details.place);
  if (place === "") problems.place = "missing";
  else if ([...place].length > MAX_PLACE_CHARS) problems.place = "too_long";
  if (details.whatsapp.trim() !== "" && normaliseWhatsAppNumber(details.whatsapp) === null) {
    problems.whatsapp = "invalid";
  }
  return problems;
}

// Checks the request with the server's own rules before it is sent, so the
// form can say what to fix without a round trip.
export function checkCreateRequest(
  request: CreateCardRequest,
): { ok: true } | { ok: false; code: string; message: string } {
  const parsed = parseCreateRequest(JSON.stringify(request));
  return parsed.ok ? { ok: true } : { ok: false, code: parsed.code, message: parsed.message };
}
