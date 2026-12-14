"use client";

// The study sessions kept on this phone, as a store the screens can watch.
// A save here updates every screen that shows them, and a change made in
// another tab of the same browser arrives through the storage event.

import { useSyncExternalStore } from "react";
import type { Session } from "./session";
import { browserStorage, readSessions, STORAGE_KEY, writeSession } from "./storage";

const listeners = new Set<() => void>();
const NONE: Session[] = [];

let cached: { raw: string | null; sessions: Session[] } = { raw: null, sessions: NONE };
let storageWorks: boolean | null = null;

function storage(): Storage | null {
  const found = browserStorage();
  storageWorks = found !== null;
  return found;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function snapshot(): Session[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cached.raw) {
    cached = { raw, sessions: raw === null ? NONE : readSessions(storage()) };
  }
  return cached.sessions;
}

/** Every session kept on this phone, oldest first. Empty on the server. */
export function useStoredSessions(): Session[] {
  return useSyncExternalStore(subscribe, snapshot, () => NONE);
}

function keepsAnswers(): boolean {
  if (storageWorks === null) storage();
  return storageWorks === true;
}

/** False when this browser does not keep answers (a private window, for example). */
export function useKeepsAnswers(): boolean {
  return useSyncExternalStore(subscribe, keepsAnswers, () => true);
}

/** Saves a session and tells every screen. Returns false when the phone did not keep it. */
export function saveSession(session: Session): boolean {
  const kept = writeSession(storage(), session);
  for (const listener of listeners) listener();
  return kept;
}

/** For tests: forgets what was read before. */
export function resetStudyStoreForTests(): void {
  cached = { raw: null, sessions: NONE };
  storageWorks = null;
}
