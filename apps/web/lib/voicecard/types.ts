import type { WovenPattern } from "@/lib/voicecard/pattern";

// Shapes shared by the card routes, the card pages and the database.
// The database columns are in docs/contract.md section 2.5.

// A person card is about its speaker. A stall card is for a family business
// or a stall: its name is the business or stall name, and it says what the
// business sells or makes (docs/contract.md section 2.5).
export const CARD_KINDS = ["person", "stall"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

// One caption line of a card, as stored in voice_cards.lines.
export type CardLine = {
  id: number;
  start: number;
  end: number;
  // The caption the card shows. The speaker may have fixed words.
  text_ar: string;
  // What the speech model wrote, kept so the card can say a line was edited.
  model_text_ar: string;
  // Glossary term ids found in text_ar, each once, in reading order.
  terms: string[];
  // Translations by language code, for example { "en": "..." }. A language
  // is missing when its translation was not available at publishing.
  translations: Record<string, string>;
};

// A line as anyone may read it.
export type PublicCardLine = {
  id: number;
  start: number;
  end: number;
  text_ar: string;
  edited: boolean;
  terms: string[];
  translations: Record<string, string>;
};

// What makes a card a person card or a stall card. The server always says
// which. A person card may leave both out, so a card read from a server
// older than stall cards, or written before them, reads as a person card.
export type CardKindFields =
  | { kind?: "person"; offer?: null }
  | {
      kind: "stall";
      // What the business sells or makes, in a few words.
      offer: string;
    };

// A card as anyone may read it: the card page, GET /api/cards/{id}.
export type PublicCard = CardKindFields & {
  id: string;
  // Example cards are built in, made with a computer voice.
  example: boolean;
  // For an example card, what made the voice. Null for a person's card.
  voice: string | null;
  published_at: string | null;
  // The name the card shows: the speaker's name on a person card, the
  // business or stall name on a stall card.
  speaker_name: string;
  place: string | null;
  whatsapp: string | null;
  model_id: string;
  duration: number;
  lines: PublicCardLine[];
  terms: string[];
  pattern: WovenPattern;
  audio_url: string;
};

export type ConsentLanguage = "ar" | "en";

// What the card recorder sends once the person has agreed to the consent
// text: POST /api/cards.
export type CreateCardRequest = {
  consent: { given: true; version: string; language: ConsentLanguage };
  // Left out for a person card.
  kind?: CardKind;
  // The speaker's name, or on a stall card the business or stall name.
  speaker_name: string;
  // What the business sells or makes. Only on a stall card.
  offer?: string;
  place: string;
  whatsapp: string | null;
  model_id: string;
  lines: { id: number; start: number; end: number; text_ar: string; model_text_ar: string }[];
};

export type CreateCardResponse = {
  id: string;
  // Shown once. Only its SHA-256 is stored.
  owner_token: string;
  // The browser uploads the WAV here with one PUT. It works for 2 hours.
  upload: { url: string; method: "PUT"; content_type: "audio/wav" };
  // The private delete page. The token travels in the part after #, which
  // browsers never send to a server.
  delete_path: string;
};

export type CardErrorCode =
  | "invalid_request"
  | "consent_required"
  | "invalid_whatsapp"
  | "request_too_large"
  | "rate_limited"
  | "cards_full"
  | "cards_unavailable"
  | "not_found"
  | "audio_missing"
  | "audio_invalid"
  | "storage_failed"
  | "database_failed";

export type CardErrorBody = { error: { code: CardErrorCode; message: string } };
