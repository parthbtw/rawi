"use client";

import { useSyncExternalStore } from "react";

// The Voice cards made on this phone, as the Voice card screens keep them
// (lib/voicecard/owned.ts on that branch: localStorage "rawi.voicecards.v1").
// Home only reads the list, to show the small cards.

export const OWNED_CARDS_KEY = "rawi.voicecards.v1";
/** Sent by the Voice card screens after they change the list in this tab. */
export const OWNED_CARDS_EVENT = "rawi:voicecards";

/**
 * The shared element name of a Voice card: the card page gives its open tall
 * card the same name, so a small card on Home grows into it.
 */
export function voiceCardMorphName(id: string): string {
  return `card-${id}`;
}

export type OwnedCard = {
  id: string;
  speakerName: string;
  createdAt: string;
};

const NONE: OwnedCard[] = [];
let lastRaw: string | null = null;
let lastCards: OwnedCard[] = NONE;

export function parseOwnedCards(raw: string | null): OwnedCard[] {
  if (!raw) return NONE;
  try {
    const data: unknown = JSON.parse(raw);
    const list = Array.isArray(data) ? data : (data as { cards?: unknown })?.cards;
    if (!Array.isArray(list)) return NONE;
    return list.flatMap((item) => {
      const card = item as Partial<OwnedCard>;
      return typeof card.id === "string" && typeof card.speakerName === "string"
        ? [{ id: card.id, speakerName: card.speakerName, createdAt: String(card.createdAt ?? "") }]
        : [];
    });
  } catch {
    return NONE;
  }
}

function read(): OwnedCard[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(OWNED_CARDS_KEY);
  } catch {
    raw = null;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastCards = parseOwnedCards(raw);
  }
  return lastCards;
}

function subscribe(onChange: () => void): () => void {
  // A storage event comes only from other tabs; the Voice card screens also
  // announce a change in this tab.
  window.addEventListener("storage", onChange);
  window.addEventListener(OWNED_CARDS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(OWNED_CARDS_EVENT, onChange);
  };
}

export function useOwnedCards(): OwnedCard[] {
  return useSyncExternalStore(subscribe, read, () => NONE);
}
