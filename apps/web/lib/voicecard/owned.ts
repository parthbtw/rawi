import { isWovenPattern, type WovenPattern } from "@/lib/voicecard/pattern";
import { isOwnerToken } from "@/lib/voicecard/token";
import { isCardId } from "@/lib/voicecard/validate";

// The cards made on this phone, kept in the browser's local storage so the
// owner can find the private delete link again. Nothing here is sent to a
// server. Clearing the browser's data forgets them; the delete link shown
// after publishing still works.

export const OWNED_CARDS_KEY = "rawi.voicecards.v1";
// Sent on this page when the list changes here. The browser's own storage
// event only reaches other tabs.
export const OWNED_CARDS_EVENT = "rawi:voicecards";
const MAX_OWNED = 50;

export type OwnedCard = {
  id: string;
  ownerToken: string;
  speakerName: string;
  // When it was made, as an ISO time.
  createdAt: string;
  // The face of the card, so the card page can show this phone's other
  // cards beside the one that is open. Lists kept before these were added
  // have neither.
  place?: string | null;
  pattern?: WovenPattern;
  // What a stall sells, kept for a stall card's face. Null or missing on a
  // person card.
  offer?: string | null;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

// A kept card, or null when it lacks what deleting it needs. A face that
// does not read right is left out rather than losing the card's token.
function ownedCardOf(value: unknown): OwnedCard | null {
  if (typeof value !== "object" || value === null) return null;
  const card = value as Record<string, unknown>;
  if (
    typeof card.id !== "string" ||
    !isCardId(card.id) ||
    !isOwnerToken(card.ownerToken) ||
    typeof card.speakerName !== "string" ||
    typeof card.createdAt !== "string"
  ) {
    return null;
  }
  const owned: OwnedCard = {
    id: card.id,
    ownerToken: card.ownerToken,
    speakerName: card.speakerName,
    createdAt: card.createdAt,
  };
  if (card.place === null || typeof card.place === "string") owned.place = card.place;
  if (isWovenPattern(card.pattern)) owned.pattern = card.pattern;
  if (card.offer === null || typeof card.offer === "string") owned.offer = card.offer;
  return owned;
}

function announce(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OWNED_CARDS_EVENT));
}

export function ownedCards(storage: StorageLike): OwnedCard[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OWNED_CARDS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value) => {
      const card = ownedCardOf(value);
      return card === null ? [] : [card];
    });
  } catch {
    return [];
  }
}

// Newest first. Returns false when the browser refused to store it, for
// example in a private window that is full.
export function rememberOwnedCard(storage: StorageLike, card: OwnedCard): boolean {
  const others = ownedCards(storage).filter((owned) => owned.id !== card.id);
  try {
    storage.setItem(OWNED_CARDS_KEY, JSON.stringify([card, ...others].slice(0, MAX_OWNED)));
    announce();
    return true;
  } catch {
    return false;
  }
}

export function forgetOwnedCard(storage: StorageLike, id: string): void {
  const rest = ownedCards(storage).filter((owned) => owned.id !== id);
  try {
    storage.setItem(OWNED_CARDS_KEY, JSON.stringify(rest));
    announce();
  } catch {
    // Nothing more to do.
  }
}

// The private delete page of a card. The token goes after the #, which the
// browser never sends to a server or puts in a server's logs.
export function deletePathFor(id: string, ownerToken: string): string {
  return `/card/${id}/delete#${ownerToken}`;
}

// Reads the token from the delete page's address, or null.
export function tokenFromHash(hash: string): string | null {
  const token = hash.startsWith("#") ? hash.slice(1) : hash;
  return isOwnerToken(token) ? token : null;
}
