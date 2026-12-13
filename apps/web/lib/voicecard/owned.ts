import { isOwnerToken } from "@/lib/voicecard/token";
import { isCardId } from "@/lib/voicecard/validate";

// The cards made on this phone, kept in the browser's local storage so the
// owner can find the private delete link again. Nothing here is sent to a
// server. Clearing the browser's data forgets them; the delete link shown
// after publishing still works.

export const OWNED_CARDS_KEY = "rawi.voicecards.v1";
const MAX_OWNED = 50;

export type OwnedCard = {
  id: string;
  ownerToken: string;
  speakerName: string;
  // When it was made, as an ISO time.
  createdAt: string;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function isOwnedCard(value: unknown): value is OwnedCard {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Record<string, unknown>;
  return (
    typeof card.id === "string" &&
    isCardId(card.id) &&
    isOwnerToken(card.ownerToken) &&
    typeof card.speakerName === "string" &&
    typeof card.createdAt === "string"
  );
}

export function ownedCards(storage: StorageLike): OwnedCard[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OWNED_CARDS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isOwnedCard) : [];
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
    return true;
  } catch {
    return false;
  }
}

export function forgetOwnedCard(storage: StorageLike, id: string): void {
  const rest = ownedCards(storage).filter((owned) => owned.id !== id);
  try {
    storage.setItem(OWNED_CARDS_KEY, JSON.stringify(rest));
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
