"use client";

import { useSyncExternalStore } from "react";

// The Voice cards made on this phone, as the Voice card screens keep them
// (lib/voicecard/owned.ts on that branch: localStorage "rawi.voicecards.v1").
// Home only reads the list, to show the small cards.

export const OWNED_CARDS_KEY = "rawi.voicecards.v1";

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
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function useOwnedCards(): OwnedCard[] {
  return useSyncExternalStore(subscribe, read, () => NONE);
}
