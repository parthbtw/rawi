import { ARABIC_ONLY, isPickableLanguage, READING_LANGUAGES } from "@/lib/majlis/languages";

// What this browser keeps about Majlis rooms, in localStorage:
//
//   rawi.majlis.hosts   rooms started here: the host token, which only this
//                       browser holds, and the next line number, so a
//                       reloaded host page goes on where it stopped.
//   rawi.majlis.reader  this phone's reader id (one for every room), its
//                       last reading language, and per room the last line
//                       whose heritage words went to the Word passport.
//
// Nothing here leaves the browser except the host token, which goes only
// to this app's own server.

export const HOSTS_KEY = "rawi.majlis.hosts";
export const READER_KEY = "rawi.majlis.reader";
// The reading language chosen on the More screen (lib/app/settings.ts of
// the app thread). A Majlis starts from it when this phone never joined one.
export const APP_READING_LANG_KEY = "rawi.readingLang";

// Host rooms are forgotten a week after they started. A saved room lives
// longer on the server, but its code stops after 24 hours anyway.
const HOST_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
// Per room notes of the reader are kept for two days.
const READER_ROOM_KEEP_MS = 2 * 24 * 60 * 60 * 1000;

export type HostRecord = {
  roomId: string;
  token: string;
  code: string | null;
  title: string | null;
  // The seq the next line gets.
  nextSeq: number;
  // The language under the Arabic on the big screen, or "ar" for none.
  stageLang: string;
  createdAt: string;
};

type ReaderRoomNote = { collectedUpTo: number; seenAt: number };

export type ReaderRecord = {
  readerId: string | null;
  lang: string | null;
  rooms: Record<string, ReaderRoomNote>;
};

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  const store = storage();
  if (store === null) return null;
  try {
    const raw = store.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

const CHANGE_EVENT = "rawi:majlis";

function writeJson(key: string, value: unknown): void {
  const store = storage();
  if (store === null) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the page still works until it is closed.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// For useSyncExternalStore: changes made in this tab or another one.
export function subscribeDevice(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asHostRecord(value: unknown): HostRecord | null {
  if (!isRecord(value)) return null;
  const { roomId, token, code, title, nextSeq, stageLang, createdAt } = value;
  if (typeof roomId !== "string" || typeof token !== "string" || typeof createdAt !== "string") {
    return null;
  }
  return {
    roomId,
    token,
    code: typeof code === "string" ? code : null,
    title: typeof title === "string" ? title : null,
    nextSeq: typeof nextSeq === "number" && Number.isInteger(nextSeq) && nextSeq >= 0 ? nextSeq : 0,
    stageLang: isPickableLanguage(stageLang) ? stageLang : "en",
    createdAt,
  };
}

function readHosts(now: number): HostRecord[] {
  const raw = readJson(HOSTS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw
    .map(asHostRecord)
    .filter((record): record is HostRecord => record !== null)
    .filter((record) => now - Date.parse(record.createdAt) < HOST_KEEP_MS);
}

// Rooms started on this device, newest first.
export function hostRooms(now: number = Date.now()): HostRecord[] {
  return readHosts(now).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const NO_ROOMS: HostRecord[] = [];
let hostsSnapshot: { raw: string | null; rooms: HostRecord[] } | null = null;

// The same list, kept while the stored text does not change, so React can
// compare it (useSyncExternalStore).
export function hostRoomsSnapshot(): HostRecord[] {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(HOSTS_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (hostsSnapshot !== null && hostsSnapshot.raw === raw) return hostsSnapshot.rooms;
  const rooms = raw === null ? NO_ROOMS : hostRooms();
  hostsSnapshot = { raw, rooms };
  return rooms;
}

export function serverHostRooms(): HostRecord[] {
  return NO_ROOMS;
}

export function hostRoom(roomId: string, now: number = Date.now()): HostRecord | null {
  return readHosts(now).find((record) => record.roomId === roomId) ?? null;
}

export function saveHostRoom(record: HostRecord, now: number = Date.now()): void {
  const others = readHosts(now).filter((item) => item.roomId !== record.roomId);
  writeJson(HOSTS_KEY, [record, ...others]);
}

export function updateHostRoom(
  roomId: string,
  change: Partial<Omit<HostRecord, "roomId" | "token">>,
  now: number = Date.now(),
): void {
  const record = hostRoom(roomId, now);
  if (record === null) return;
  saveHostRoom({ ...record, ...change }, now);
}

export function forgetHostRoom(roomId: string, now: number = Date.now()): void {
  writeJson(
    HOSTS_KEY,
    readHosts(now).filter((record) => record.roomId !== roomId),
  );
}

function readReader(now: number): ReaderRecord {
  const raw = readJson(READER_KEY);
  const record: ReaderRecord = { readerId: null, lang: null, rooms: {} };
  if (!isRecord(raw)) return record;
  if (typeof raw.readerId === "string" && /^[0-9a-f-]{36}$/i.test(raw.readerId)) {
    record.readerId = raw.readerId;
  }
  if (isPickableLanguage(raw.lang)) record.lang = raw.lang;
  if (isRecord(raw.rooms)) {
    for (const [roomId, note] of Object.entries(raw.rooms)) {
      if (!isRecord(note)) continue;
      const { collectedUpTo, seenAt } = note;
      if (typeof collectedUpTo !== "number" || typeof seenAt !== "number") continue;
      if (now - seenAt > READER_ROOM_KEEP_MS) continue;
      record.rooms[roomId] = { collectedUpTo, seenAt };
    }
  }
  return record;
}

export function readerRecord(now: number = Date.now()): ReaderRecord {
  return readReader(now);
}

export function saveReader(
  change: { readerId?: string; lang?: string },
  now: number = Date.now(),
): void {
  const record = readReader(now);
  writeJson(READER_KEY, {
    ...record,
    readerId: change.readerId ?? record.readerId,
    lang: change.lang ?? record.lang,
  });
}

// The last line of the room whose heritage words went to the passport, or
// -1 when none did yet.
export function collectedUpTo(roomId: string, now: number = Date.now()): number {
  return readReader(now).rooms[roomId]?.collectedUpTo ?? -1;
}

export function setCollectedUpTo(roomId: string, seq: number, now: number = Date.now()): void {
  const record = readReader(now);
  const before = record.rooms[roomId]?.collectedUpTo ?? -1;
  record.rooms[roomId] = { collectedUpTo: Math.max(before, seq), seenAt: now };
  writeJson(READER_KEY, record);
}

// The language a phone reads in when it joins: its last Majlis language,
// else the language chosen on the More screen, else the phone's own
// language when Rawi has it, else English.
export function startingLanguage(navigatorLanguage?: string): string {
  const own = readReader(Date.now()).lang;
  if (own !== null) return own;
  const store = storage();
  let app: string | null = null;
  try {
    app = store?.getItem(APP_READING_LANG_KEY) ?? null;
  } catch {
    app = null;
  }
  if (isPickableLanguage(app)) return app;
  const phone = (navigatorLanguage ?? "").toLowerCase().split("-")[0];
  if (phone === ARABIC_ONLY) return ARABIC_ONLY;
  if (READING_LANGUAGES.some((language) => language.code === phone)) return phone;
  return "en";
}
