import { type CaptionPart, findTermSpans, splitCaption } from "@/lib/glossary/match";
import { termById } from "@/lib/glossary/terms";
import { exampleCaptionsSavedOn } from "@/lib/voicecard/examples";
import type { WovenPattern } from "@/lib/voicecard/pattern";
import type { PublicCard } from "@/lib/voicecard/types";
import { whatsAppLink } from "@/lib/voicecard/whatsapp";

// What the card page and the print page show, worked out from a public card
// so the screens only draw it. Nothing here reads the network.

export type ReadingLanguage = "ar" | "en";

export type CardLineView = {
  id: number;
  start: number;
  end: number;
  // The Arabic caption, split into plain text and heritage words.
  parts: CaptionPart[];
  // Heritage terms in this line, each once, in reading order.
  termIds: string[];
  // The line in the visitor's language when that is not Arabic. Null when
  // the visitor reads Arabic or the translation is missing.
  translation: string | null;
  // The speaker fixed a word the model wrote.
  edited: boolean;
};

export type CardTermView = {
  id: string;
  term: string;
  transliteration: string;
  explanation: string;
};

export type CardView = {
  id: string;
  example: boolean;
  // For an example card, the computer voices that spoke it.
  voice: string | null;
  speakerName: string;
  place: string | null;
  // The model that wrote the captions, and for an example card the day its
  // captions were saved.
  modelId: string;
  captionsSavedOn: string | null;
  publishedAt: string | null;
  duration: number;
  lines: CardLineView[];
  terms: CardTermView[];
  pattern: WovenPattern;
  audioUrl: string;
  // The card's own address, for the QR code on its back and for sharing.
  cardUrl: string;
  // Opens WhatsApp with a message ready. Null without a number.
  whatsappUrl: string | null;
};

export type CardViewOptions = {
  language: ReadingLanguage;
  // The site's address, for example https://rawi-captions.vercel.app
  origin: string;
  // The message WhatsApp opens with, in the visitor's language. It gets the
  // card's address.
  whatsappMessage?: (cardUrl: string) => string;
};

export function cardPath(id: string): string {
  return `/card/${encodeURIComponent(id)}`;
}

export function cardUrl(origin: string, id: string): string {
  const url = new URL(origin);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The site address must start with https:// or http://.");
  }
  return `${url.origin}${cardPath(id)}`;
}

export function cardView(card: PublicCard, options: CardViewOptions): CardView {
  const url = cardUrl(options.origin, card.id);
  const lines = card.lines.map((line) => {
    const spans = findTermSpans(line.text_ar);
    return {
      id: line.id,
      start: line.start,
      end: line.end,
      parts: splitCaption(line.text_ar, spans),
      termIds: [...new Set(spans.map((span) => span.termId))],
      translation:
        options.language === "ar" ? null : (line.translations[options.language] ?? null),
      edited: line.edited,
    };
  });
  const terms: CardTermView[] = [];
  for (const id of card.terms) {
    const term = termById(id);
    // A term the glossary no longer has is left out.
    if (term === undefined) continue;
    terms.push({
      id: term.id,
      term: term.term,
      transliteration: term.transliteration,
      explanation: term.explanation_en,
    });
  }
  return {
    id: card.id,
    example: card.example,
    voice: card.voice,
    speakerName: card.speaker_name,
    place: card.place,
    modelId: card.model_id,
    captionsSavedOn: card.example ? exampleCaptionsSavedOn(card.id) : null,
    publishedAt: card.published_at,
    duration: card.duration,
    lines,
    terms,
    pattern: card.pattern,
    audioUrl: card.audio_url,
    cardUrl: url,
    whatsappUrl:
      card.whatsapp === null ? null : whatsAppLink(card.whatsapp, options.whatsappMessage?.(url) ?? ""),
  };
}

// The line being spoken at a time in the recording, or null between lines.
export function lineAt(lines: readonly CardLineView[], seconds: number): CardLineView | null {
  return lines.find((line) => seconds >= line.start && seconds < line.end) ?? null;
}

// Lines whose end the playback passed while it moved from one time to a
// later one. The card page adds their heritage words to the visitor's word
// passport once each.
export function linesEndedBetween(
  lines: readonly CardLineView[],
  from: number,
  to: number,
): CardLineView[] {
  if (!(to > from)) return [];
  return lines.filter((line) => line.end > from && line.end <= to);
}
