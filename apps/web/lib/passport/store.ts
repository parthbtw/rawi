import { termById } from "@/lib/glossary/terms";

// The Word passport: every heritage word heard on this phone, kept in the
// browser's localStorage. There is no account and nothing leaves the phone.
// Only glossary ids, dates and where a word was heard are kept, never what
// was said.

// "daily" is a word added from the phrase of the day on Home.
export type PassportSource = "listen" | "clip" | "story" | "majlis" | "card" | "daily";

const SOURCES: readonly PassportSource[] = ["listen", "clip", "story", "majlis", "card", "daily"];

export type CollectedWord = {
  // The glossary id of the word.
  id: string;
  // ISO dates of the first and the latest time the word was heard.
  firstHeard: string;
  lastHeard: string;
  // How many times the word was collected, at most once for each call of
  // collect().
  times: number;
  // Where it was heard, in the order first seen.
  sources: PassportSource[];
};

export type Passport = {
  // In the order the words were first heard.
  words: readonly CollectedWord[];
};

export const STORAGE_KEY = "rawi.passport.v1";

type Stored = {
  version: 1;
  words: CollectedWord[];
};

const EMPTY: Passport = Object.freeze({ words: Object.freeze([]) });

let current: Passport | null = null;
// The stored text that `current` was read from or saved as. A different
// text in storage means another tab of the app changed the passport.
let currentRaw: string | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Some browsers refuse localStorage outright, for example with all site
    // data blocked.
    return null;
  }
}

// A stored word, or null when it is malformed or its term has left the
// glossary. Places it was heard that this version does not know are left
// out, and the word is kept.
function readWord(value: unknown): CollectedWord | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const word = value as Record<string, unknown>;
  if (
    typeof word.id !== "string" ||
    termById(word.id) === undefined ||
    typeof word.firstHeard !== "string" ||
    typeof word.lastHeard !== "string" ||
    !Number.isInteger(word.times) ||
    (word.times as number) < 1 ||
    !Array.isArray(word.sources)
  ) {
    return null;
  }
  return {
    id: word.id,
    firstHeard: word.firstHeard,
    lastHeard: word.lastHeard,
    times: word.times as number,
    sources: word.sources.filter((source): source is PassportSource =>
      SOURCES.includes(source as PassportSource),
    ),
  };
}

function readRaw(): string | null {
  try {
    return storage()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

// Reads stored text, keeping only well formed words for terms that are
// still in the glossary. Anything unreadable counts as an empty passport.
function parse(raw: string | null): Passport {
  if (raw === null) {
    return EMPTY;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Stored> | null;
    if (parsed?.version !== 1 || !Array.isArray(parsed.words)) {
      return EMPTY;
    }
    const seen = new Set<string>();
    const words: CollectedWord[] = [];
    for (const value of parsed.words) {
      const word = readWord(value);
      if (word !== null && !seen.has(word.id)) {
        seen.add(word.id);
        words.push(word);
      }
    }
    return { words };
  } catch {
    return EMPTY;
  }
}

function save(passport: Passport): void {
  const stored: Stored = { version: 1, words: [...passport.words] };
  const raw = JSON.stringify(stored);
  try {
    const place = storage();
    if (place !== null) {
      place.setItem(STORAGE_KEY, raw);
      currentRaw = raw;
    }
  } catch {
    // Storage is full or refused. The words still count until the page is
    // closed.
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

// The passport as it is now. The same object comes back until it changes,
// as useSyncExternalStore needs.
export function getPassport(): Passport {
  if (current === null) {
    currentRaw = readRaw();
    current = parse(currentRaw);
  }
  return current;
}

// What the server renders: an empty passport, because the words live only
// in the browser.
export function getServerPassport(): Passport {
  return EMPTY;
}

// Adds the words heard. Unknown ids and repeats are ignored. Returns the ids
// that are new to this passport, in the order given, so a screen can show
// them flying to the passport.
export function collect(
  ids: readonly string[],
  source: PassportSource,
  now: Date = new Date(),
): string[] {
  const known = [...new Set(ids)].filter((id) => termById(id) !== undefined);
  if (known.length === 0) {
    return [];
  }
  // Another tab may have collected words since this one last read them.
  // Start from those, so neither tab's words are lost.
  const raw = readRaw();
  if (raw !== null && raw !== currentRaw) {
    currentRaw = raw;
    current = parse(raw);
  }
  const at = now.toISOString();
  const words = [...getPassport().words];
  const index = new Map(words.map((word, position) => [word.id, position]));
  const added: string[] = [];
  for (const id of known) {
    const position = index.get(id);
    if (position === undefined) {
      index.set(id, words.length);
      words.push({ id, firstHeard: at, lastHeard: at, times: 1, sources: [source] });
      added.push(id);
      continue;
    }
    const word = words[position];
    words[position] = {
      ...word,
      lastHeard: at,
      times: word.times + 1,
      sources: word.sources.includes(source) ? word.sources : [...word.sources, source],
    };
  }
  current = { words };
  save(current);
  notify();
  return added;
}

// Whether this browser lets Rawi keep the words between visits. Some
// browsers refuse storage, for example with all site data blocked.
export function canKeepWords(): boolean {
  const place = storage();
  if (place === null) {
    return false;
  }
  const probe = `${STORAGE_KEY}.probe`;
  try {
    place.setItem(probe, "1");
    place.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function hasWord(id: string): boolean {
  return getPassport().words.some((word) => word.id === id);
}

// Empties the passport on this phone.
export function clearPassport(): void {
  current = EMPTY;
  currentRaw = null;
  try {
    storage()?.removeItem(STORAGE_KEY);
    // A word heard again after emptying is pressed in as new.
    storage()?.removeItem(SEEN_KEY);
  } catch {
    // Nothing to remove.
  }
  notify();
}

// The ids of the words the visitor has already seen in the passport, kept
// apart from the words so the store's own record stays as it is. Words not
// in it are pressed in as new stamps when the passport opens.
export const SEEN_KEY = "rawi.passport.seen.v1";

export function getSeenIds(): Set<string> {
  try {
    const raw = storage()?.getItem(SEEN_KEY) ?? null;
    const value: unknown = raw === null ? [] : JSON.parse(raw);
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

// Remembers that the visitor has seen these words in the passport.
export function markSeen(ids: readonly string[]): void {
  const seen = getSeenIds();
  const before = seen.size;
  for (const id of ids) {
    seen.add(id);
  }
  if (seen.size === before) {
    return;
  }
  try {
    storage()?.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    // Without storage every word stays new; nothing else changes.
  }
}

function onStorage(event: StorageEvent): void {
  // Another tab of the app changed the passport.
  if (event.key !== STORAGE_KEY && event.key !== null) {
    return;
  }
  const raw = readRaw();
  if (current !== null && raw === currentRaw) {
    return;
  }
  currentRaw = raw;
  current = parse(raw);
  notify();
}

// For useSyncExternalStore. Also follows changes made in other tabs.
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

// Forgets the copy kept in memory, so the next read comes from storage.
// For tests.
export function resetPassportCacheForTests(): void {
  current = null;
  currentRaw = null;
}
