import { findTermSpans } from "@/lib/glossary/match";
import data from "@/lib/voicecard/examples.json";
import { PATTERN_VERSION } from "@/lib/voicecard/pattern";
import type { PublicCard } from "@/lib/voicecard/types";

// Built in example cards. They are made with computer voices, so the card
// page labels them "example, computer voice", and they never touch the
// database or the speech service: captions, English lines and the pattern
// were saved in examples.json, and the audio is in the public sample store.
// The example stall card is a made up stall, labelled so on its page.

type ExampleData = {
  id: string;
  kind?: "stall";
  // A made up stall, in English. The card page shows these from the
  // interface text, in the visitor's language.
  stall?: { name: string; offer: string; place: string };
  file: string;
  voice: string;
  // model: the live speech service wrote the captions, on captions_saved_on.
  // script: no model wrote them. They are the script the computer voice
  // read, and model_id says "script".
  captions: "model" | "script";
  model_id: string;
  captions_saved_on: string | null;
  duration: number;
  pattern: number[];
  lines: { id: number; start: number; end: number; text_ar: string; text_en: string }[];
};

const EXAMPLES = (data as { cards: ExampleData[] }).cards;

export const EXAMPLE_CARD_IDS: string[] = EXAMPLES.map((card) => card.id);

export function isExampleCardId(id: string): boolean {
  return EXAMPLE_CARD_IDS.includes(id);
}

// The file of an example card in the sample store, or null.
export function exampleAudioFile(id: string): string | null {
  return EXAMPLES.find((card) => card.id === id)?.file ?? null;
}

// The day an example card's captions were saved from the live speech
// service (YYYY-MM-DD), or null. The card says "saved captions" with it.
export function exampleCaptionsSavedOn(id: string): string | null {
  return EXAMPLES.find((card) => card.id === id)?.captions_saved_on ?? null;
}

// Whether an example card's captions are the script its computer voice
// read, rather than words a model wrote.
export function exampleCaptionsFromScript(id: string): boolean {
  return EXAMPLES.find((card) => card.id === id)?.captions === "script";
}

function uniqueTerms(text: string): string[] {
  return [...new Set(findTermSpans(text).map((span) => span.termId))];
}

// samplesBaseUrl is NEXT_PUBLIC_SAMPLES_BASE_URL. Without it the audio is
// served through the card audio route, which then answers 404.
export function exampleCard(id: string, samplesBaseUrl: string | null): PublicCard | null {
  const card = EXAMPLES.find((example) => example.id === id);
  if (card === undefined) return null;
  const lines = card.lines.map((line) => ({
    id: line.id,
    start: line.start,
    end: line.end,
    text_ar: line.text_ar,
    edited: false,
    terms: uniqueTerms(line.text_ar),
    translations: { en: line.text_en },
  }));
  const stall = card.kind === "stall" && card.stall !== undefined ? card.stall : null;
  return {
    id: card.id,
    example: true,
    voice: card.voice,
    published_at: null,
    ...(stall ? { kind: "stall" as const, offer: stall.offer } : { kind: "person" as const, offer: null }),
    speaker_name: stall ? stall.name : "Example",
    place: stall ? stall.place : null,
    whatsapp: null,
    model_id: card.model_id,
    duration: card.duration,
    lines,
    terms: [...new Set(lines.flatMap((line) => line.terms))],
    pattern: { version: PATTERN_VERSION, columns: card.pattern },
    audio_url: samplesBaseUrl
      ? `${samplesBaseUrl.replace(/\/+$/, "")}/${card.file}`
      : `/api/cards/${card.id}/audio`,
  };
}

export function exampleCards(samplesBaseUrl: string | null): PublicCard[] {
  return EXAMPLE_CARD_IDS.map((id) => exampleCard(id, samplesBaseUrl) as PublicCard);
}
