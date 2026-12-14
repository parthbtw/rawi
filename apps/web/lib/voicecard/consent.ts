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

export const CONSENT_VERSIONS = ["1"] as const;
export const CURRENT_CONSENT_VERSION = "1";

export function isConsentVersion(value: unknown): value is (typeof CONSENT_VERSIONS)[number] {
  return typeof value === "string" && (CONSENT_VERSIONS as readonly string[]).includes(value);
}
