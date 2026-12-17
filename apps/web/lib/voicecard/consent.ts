import type { CardKind } from "@/lib/voicecard/types";

// Versions of the consent text a person agrees to before a Voice card is
// stored. The text itself is interface text and lives with the other
// interface strings, in English and Arabic, under the same version. A new
// wording gets a new version, and old versions stay listed so the cards
// made under them still name the text their owners agreed to.
//
// Version 1 says, in plain words: your voice, the words, your name and
// place, and your WhatsApp number if you add one, go on a public card;
// anyone with the link or the QR code can see and hear it; record only your
// own voice or people who agreed; the words (not the voice) are sent to a
// translation service; you get a private link that deletes the card and the
// recording at any time.
//
// Version stall-1 is the text for a stall card. It keeps every point of
// version 1, with the business or stall name in place of the person's name,
// and adds what is different about a stall card: the card is public and is
// meant to be shared and printed, the WhatsApp number on it can be seen and
// used by anyone, and the private link deletes it at any time.

export const CONSENT_VERSIONS = ["1", "stall-1"] as const;
export type ConsentVersion = (typeof CONSENT_VERSIONS)[number];

export const CURRENT_CONSENT_VERSION = "1";
export const CURRENT_STALL_CONSENT_VERSION = "stall-1";

// The versions that fit each kind of card. A person card never takes the
// stall text and a stall card never takes the person text, because each
// says what goes on that kind of card.
const VERSIONS_BY_KIND: Record<CardKind, readonly ConsentVersion[]> = {
  person: ["1"],
  stall: ["stall-1"],
};

export function isConsentVersion(value: unknown): value is ConsentVersion {
  return typeof value === "string" && (CONSENT_VERSIONS as readonly string[]).includes(value);
}

export function isConsentVersionFor(kind: CardKind, value: unknown): value is ConsentVersion {
  return isConsentVersion(value) && VERSIONS_BY_KIND[kind].includes(value);
}

export function currentConsentVersion(kind: CardKind): ConsentVersion {
  return kind === "stall" ? CURRENT_STALL_CONSENT_VERSION : CURRENT_CONSENT_VERSION;
}
