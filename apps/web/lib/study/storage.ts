// The answers kept on the phone that runs the study. Nothing is sent to a
// server: answers leave the phone only when someone shares or saves the file.

import { checkSession } from "./transfer";
import type { Session } from "./session";

export const STORAGE_KEY = "rawi.study.v1";
/** Where an entry this version cannot read is kept before a new one is written. */
export const UNREADABLE_KEY = "rawi.study.v1.unreadable";

type Stored = { sessions: unknown[] };

/** The browser's storage, or null when the browser blocks it. */
export function browserStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    const probe = `${STORAGE_KEY}.probe`;
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

function readStored(storage: Storage): Stored & { readable: boolean } {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { sessions: [], readable: true };
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data === "object" && data !== null && Array.isArray((data as Stored).sessions)) {
      return { sessions: (data as Stored).sessions, readable: true };
    }
  } catch {
    // Read as empty below. writeSession keeps a copy before it writes.
  }
  return { sessions: [], readable: false };
}

/** Every session kept on this phone that fits the plan, oldest first. */
export function readSessions(storage: Storage | null): Session[] {
  if (!storage) return [];
  const sessions: Session[] = [];
  for (const value of readStored(storage).sessions) {
    const checked = checkSession(value);
    if ("session" in checked) sessions.push(checked.session);
  }
  return sessions.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

/**
 * Saves one session, replacing its older copy. Entries this version cannot
 * read are kept as they are. Returns false when the phone did not keep it.
 */
export function writeSession(storage: Storage | null, session: Session): boolean {
  if (!storage) return false;
  const stored = readStored(storage);
  const others = stored.sessions.filter(
    (value) => !(typeof value === "object" && value !== null && (value as { id?: unknown }).id === session.id),
  );
  try {
    // An entry that cannot be read is never deleted: it moves aside first.
    if (!stored.readable && storage.getItem(UNREADABLE_KEY) === null) {
      storage.setItem(UNREADABLE_KEY, storage.getItem(STORAGE_KEY) ?? "");
    }
    storage.setItem(STORAGE_KEY, JSON.stringify({ sessions: [...others, session] }));
    return true;
  } catch {
    return false;
  }
}
