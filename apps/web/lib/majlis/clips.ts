import { splitLongText } from "@/lib/majlis/hostSender";

// The host's backup for a gathering: a recorded clip whose captions were
// written once, ahead of time. Playing it needs neither the speech model
// nor a wait for translations: the page plays the audio aloud and sends
// each line to the room as the audio reaches the end of it.
//
// Clips are kept in this browser (IndexedDB), so prepare the clip on the
// phone or laptop that will play it.

export type ClipSegment = { start: number; end: number; text: string };

export type SavedClip = {
  id: string;
  name: string;
  // Seconds.
  duration: number;
  segments: ClipSegment[];
  // The speech model that wrote the captions.
  modelId: string;
  savedAt: string;
  type: string;
  audio: ArrayBuffer;
};

export type SavedClipInfo = Omit<SavedClip, "audio"> & { size: number };

// Lines of a clip in the order they are sent: by their end, empty ones left
// out, long ones split the way the host's sender splits them, so that the
// texts prepared ahead are the texts sent later.
export function clipLines(segments: readonly ClipSegment[]): ClipSegment[] {
  return [...segments]
    .filter((segment) => segment.text.trim() !== "")
    .sort((a, b) => a.end - b.end || a.start - b.start)
    .flatMap((segment) =>
      splitLongText(segment.text).map((text) => ({ start: segment.start, end: segment.end, text })),
    );
}

// Says which lines are due as the audio plays.
export class ClipCue {
  private next = 0;
  private readonly lines: ClipSegment[];

  constructor(segments: readonly ClipSegment[]) {
    this.lines = clipLines(segments);
  }

  get total(): number {
    return this.lines.length;
  }

  get sent(): number {
    return this.next;
  }

  // Lines whose end the audio has reached, each once.
  due(time: number): ClipSegment[] {
    const out: ClipSegment[] = [];
    while (this.next < this.lines.length && this.lines[this.next].end <= time + 0.05) {
      out.push(this.lines[this.next]);
      this.next += 1;
    }
    return out;
  }

  // At the end of the audio: every line not sent yet.
  rest(): ClipSegment[] {
    const out = this.lines.slice(this.next);
    this.next = this.lines.length;
    return out;
  }
}

// The texts to prepare in one request each, at most `size` lines.
export function prepareBatches(segments: readonly ClipSegment[], size: number): string[][] {
  const texts = [...new Set(clipLines(segments).map((line) => line.text))];
  const batches: string[][] = [];
  for (let index = 0; index < texts.length; index += size) {
    batches.push(texts.slice(index, index + size));
  }
  return batches;
}

const DB_NAME = "rawi-majlis";
const STORE = "clips";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot keep clips."));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The clip store could not be opened."));
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error ?? new Error("The clip store failed."));
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error("The clip store failed."));
        };
      }),
  );
}

export function isSavedClip(value: unknown): value is SavedClip {
  if (typeof value !== "object" || value === null) return false;
  const clip = value as Record<string, unknown>;
  return (
    typeof clip.id === "string" &&
    typeof clip.name === "string" &&
    typeof clip.duration === "number" &&
    Array.isArray(clip.segments) &&
    clip.audio instanceof ArrayBuffer
  );
}

export async function listClips(): Promise<SavedClipInfo[]> {
  const all = await run<unknown[]>("readonly", (store) => store.getAll());
  return all
    .filter(isSavedClip)
    .map(({ audio, ...info }) => ({ ...info, size: audio.byteLength }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function getClip(id: string): Promise<SavedClip | null> {
  const found = await run<unknown>("readonly", (store) => store.get(id));
  return isSavedClip(found) ? found : null;
}

export async function putClip(clip: SavedClip): Promise<void> {
  await run("readwrite", (store) => store.put(clip));
}

export async function deleteClip(id: string): Promise<void> {
  await run("readwrite", (store) => store.delete(id));
}
