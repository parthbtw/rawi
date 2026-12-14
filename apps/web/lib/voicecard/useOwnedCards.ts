"use client";

import { useSyncExternalStore } from "react";
import { OWNED_CARDS_EVENT, OWNED_CARDS_KEY, type OwnedCard, ownedCards } from "@/lib/voicecard/owned";

// The cards made on this phone, for a screen. The list is read again when it
// changes here or in another tab, and stays the same object while the
// stored text is the same, as useSyncExternalStore needs.

const NONE: OwnedCard[] = [];
let lastRaw: string | null = null;
let lastCards: OwnedCard[] = NONE;

function read(): OwnedCard[] {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(OWNED_CARDS_KEY);
  } catch {
    raw = null;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastCards = raw === null ? NONE : ownedCards(window.localStorage);
  }
  return lastCards;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(OWNED_CARDS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(OWNED_CARDS_EVENT, onChange);
  };
}

// Empty on the server and in the first render, then the stored list.
export function useOwnedCards(): OwnedCard[] {
  return useSyncExternalStore(subscribe, read, () => NONE);
}
