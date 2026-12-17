import { isConsentVersionFor } from "@/lib/voicecard/consent";
import {
  MAX_AUDIO_SECONDS,
  MAX_LINE_CHARS,
  MAX_LINES,
  MAX_MODEL_ID_CHARS,
  MAX_NAME_CHARS,
  MAX_OFFER_CHARS,
  MAX_PLACE_CHARS,
  MAX_TOTAL_CHARS,
} from "@/lib/voicecard/limits";
import type { CardErrorCode, CardKind, ConsentLanguage } from "@/lib/voicecard/types";
import { normaliseWhatsAppNumber } from "@/lib/voicecard/whatsapp";

// Checks what the card form sends before anything is stored.

export type ValidCreateRequest = {
  consentVersion: string;
  consentLanguage: ConsentLanguage;
  kind: CardKind;
  // The speaker's name, or on a stall card the business or stall name.
  speakerName: string;
  // What a stall sells or makes. Null on a person card.
  offer: string | null;
  place: string;
  whatsapp: string | null;
  modelId: string;
  lines: { id: number; start: number; end: number; text_ar: string; model_text_ar: string }[];
};

export type Invalid = { ok: false; status: number; code: CardErrorCode; message: string };
export type Parsed<T> = { ok: true; value: T } | Invalid;

const invalid = (message: string, code: CardErrorCode = "invalid_request"): Invalid => ({
  ok: false,
  status: 400,
  code,
  message,
});

// Control characters, the zero width space and the invisible marks that
// change text direction. They have no place in a name and can be used to
// make text look like something else. The zero width joiner and non-joiner
// (U+200D, U+200C) stay: emoji such as a family or a farmer, and the way
// some words join their letters, need them.
const HIDDEN = new RegExp(
  "[" +
    [
      [0x0000, 0x001f],
      [0x007f, 0x009f],
      [0x200b, 0x200b],
      [0x200e, 0x200f],
      [0x202a, 0x202e],
      [0x2066, 0x2069],
      [0xfeff, 0xfeff],
    ]
      .map(([from, to]) =>
        from === to
          ? String.fromCodePoint(from)
          : `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`,
      )
      .join("") +
    "]",
  "g",
);

// Normal form C, line breaks and tabs made spaces, hidden characters
// removed, runs of spaces made single.
export function cleanText(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(HIDDEN, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_AUDIO_SECONDS;
}

export function parseCreateRequest(raw: string): Parsed<ValidCreateRequest> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid("The body must be JSON.");
  }
  if (!isRecord(data)) return invalid("The body must be a JSON object.");

  // A card that names no kind is a person card, as every card was before
  // stall cards.
  let kind: CardKind;
  if (data.kind === undefined || data.kind === null || data.kind === "person") kind = "person";
  else if (data.kind === "stall") kind = "stall";
  else return invalid("The kind of card must be person or stall.");

  // Consent first: without it nothing else is read. Each kind of card has
  // its own consent text, because each says what goes on that card.
  const consent = data.consent;
  if (!isRecord(consent) || consent.given !== true) {
    return invalid("The person must agree to the consent text first.", "consent_required");
  }
  if (!isConsentVersionFor(kind, consent.version)) {
    return invalid(
      `The consent text version is not known for a ${kind} card.`,
      "consent_required",
    );
  }
  if (consent.language !== "ar" && consent.language !== "en") {
    return invalid("The consent language must be ar or en.", "consent_required");
  }

  const nameOf = kind === "stall" ? "business or stall name" : "name";
  if (typeof data.speaker_name !== "string") return invalid(`A ${nameOf} is needed.`);
  const speakerName = cleanText(data.speaker_name);
  if (speakerName === "" || [...speakerName].length > MAX_NAME_CHARS) {
    return invalid(`The ${nameOf} must have 1 to ${MAX_NAME_CHARS} characters.`);
  }

  // What a stall sells. A person card has none, and sending one is a
  // mistake of the page, not something to store quietly.
  let offer: string | null = null;
  if (kind === "stall") {
    if (typeof data.offer !== "string") return invalid("What the stall sells is needed.");
    offer = cleanText(data.offer);
    if (offer === "" || [...offer].length > MAX_OFFER_CHARS) {
      return invalid(`What the stall sells must have 1 to ${MAX_OFFER_CHARS} characters.`);
    }
  } else if (data.offer !== undefined && data.offer !== null) {
    return invalid("Only a stall card says what it sells.");
  }

  if (typeof data.place !== "string") return invalid("A place is needed.");
  const place = cleanText(data.place);
  if (place === "" || [...place].length > MAX_PLACE_CHARS) {
    return invalid(`The place must have 1 to ${MAX_PLACE_CHARS} characters.`);
  }

  let whatsapp: string | null = null;
  if (data.whatsapp !== null && data.whatsapp !== undefined && data.whatsapp !== "") {
    if (typeof data.whatsapp !== "string") {
      return invalid("The WhatsApp number must be text.", "invalid_whatsapp");
    }
    whatsapp = normaliseWhatsAppNumber(data.whatsapp);
    if (whatsapp === null) {
      return invalid("That does not look like a phone number.", "invalid_whatsapp");
    }
  }

  if (typeof data.model_id !== "string") return invalid("The model id is needed.");
  const modelId = cleanText(data.model_id);
  if (modelId === "" || modelId.length > MAX_MODEL_ID_CHARS) {
    return invalid("The model id is not valid.");
  }

  const lines = parseCardLines(data.lines);
  if (!lines.ok) return lines;

  return {
    ok: true,
    value: {
      consentVersion: consent.version,
      consentLanguage: consent.language,
      kind,
      speakerName,
      offer,
      place,
      whatsapp,
      modelId,
      lines: lines.value,
    },
  };
}

// The caption lines of a card. The maker checks the lines the person fixed
// with this too, so it never sends lines the server would refuse.
export function parseCardLines(value: unknown): Parsed<ValidCreateRequest["lines"]> {
  if (!Array.isArray(value) || value.length === 0) {
    return invalid("A card needs at least one caption line.");
  }
  if (value.length > MAX_LINES) {
    return invalid(`A card can have at most ${MAX_LINES} lines.`);
  }
  const lines: ValidCreateRequest["lines"] = [];
  const ids = new Set<number>();
  let total = 0;
  let previousEnd = 0;
  for (const line of value) {
    if (!isRecord(line)) return invalid("Every line must be an object.");
    const { id, start, end, text_ar: textAr, model_text_ar: modelTextAr } = line;
    if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || ids.has(id)) {
      return invalid("Every line needs its own whole number id.");
    }
    if (!isTime(start) || !isTime(end) || end <= start) {
      return invalid("Every line needs a start and an end inside the recording.");
    }
    if (start < previousEnd - 0.01) {
      return invalid("Lines must be in time order and must not overlap.");
    }
    if (typeof textAr !== "string" || typeof modelTextAr !== "string") {
      return invalid("Every line needs its Arabic text and the text the model wrote.");
    }
    const text = cleanText(textAr);
    const modelText = cleanText(modelTextAr);
    if (text === "") return invalid("A line cannot be empty. Remove it instead.");
    if (text.length > MAX_LINE_CHARS || modelText.length > MAX_LINE_CHARS) {
      return invalid(`A line can have at most ${MAX_LINE_CHARS} characters.`);
    }
    total += text.length;
    if (total > MAX_TOTAL_CHARS) {
      return invalid(`A card can have at most ${MAX_TOTAL_CHARS} characters of text.`);
    }
    ids.add(id);
    previousEnd = end;
    lines.push({ id, start, end, text_ar: text, model_text_ar: modelText });
  }
  return { ok: true, value: lines };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isCardId(value: string): boolean {
  return UUID.test(value);
}
