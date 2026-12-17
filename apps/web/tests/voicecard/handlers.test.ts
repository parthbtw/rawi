// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Translator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { createCardHandlers } from "@/lib/voicecard/handlers";
import {
  CREATE_LIMIT_PER_ADDRESS,
  CREATE_WINDOW_MS,
  MAX_CARDS_PER_DAY,
  MAX_CARDS_STORED,
  ORPHAN_AUDIO_AGE_MS,
  ORPHAN_SWEEP_EVERY_MS,
  STALE_UPLOAD_MS,
  UPLOAD_LINK_MS,
} from "@/lib/voicecard/limits";
import { type WovenPattern, wovenPattern } from "@/lib/voicecard/pattern";
import { type CardStore, EMPTY_WAV, type NewCardRow, type PublishedCardRow } from "@/lib/voicecard/store";
import { hashOwnerToken, newOwnerToken } from "@/lib/voicecard/token";
import type { CardErrorBody, CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
import { encodeWav } from "@/lib/voicecard/wav";
import { prerenderEnded } from "./prerender";

// The card routes run here against an in-memory stand-in for Supabase and a
// stand-in translator. Nothing in this file may reach the network: no
// speech service, no OpenAI, no Supabase.
let networkCalls: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  networkCalls = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    throw new Error("These tests must not use the network.");
  });
});
afterAll(() => {
  expect(networkCalls).not.toHaveBeenCalled();
  networkCalls.mockRestore();
});

type Row = NewCardRow & {
  status: "uploading" | "published";
  created_at: string;
  published_at: string | null;
  audio_bytes: number | null;
  duration: number | null;
  pattern: WovenPattern | null;
};

function publicRow(row: Row): PublishedCardRow {
  return {
    id: row.id,
    published_at: row.published_at as string,
    kind: row.kind,
    speaker_name: row.speaker_name,
    offer: row.offer,
    place: row.place,
    whatsapp: row.whatsapp,
    model_id: row.model_id,
    duration: row.duration as number,
    lines: row.lines,
    terms: row.terms,
    pattern: row.pattern as WovenPattern,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Behaves like the voice_cards table and the voice-cards bucket, including
// the filters the real store sends and the caps the table checks itself.
function fakeStore(clock: () => number) {
  const rows = new Map<string, Row>();
  // When each card was made, as voice_card_creations keeps it: deleting a
  // card leaves its time.
  const made: string[] = [];
  const objects = new Map<string, Uint8Array>();
  // When each file was stored, as Storage's created_at.
  const storedAt = new Map<string, number>();
  const calls: string[] = [];
  const failures: Partial<Record<keyof CardStore, Error>> = {};
  const step = (name: keyof CardStore) => {
    calls.push(name);
    const failure = failures[name];
    if (failure) throw failure;
  };
  const store: CardStore = {
    async countSince(isoTime) {
      step("countSince");
      return made.filter((time) => time >= isoTime).length;
    },
    async countAll() {
      step("countAll");
      return rows.size;
    },
    async insert(row) {
      step("insert");
      // What voice_cards_within_limits in the cards migration does.
      const dayAgo = new Date(clock() - DAY_MS).toISOString();
      const today = made.filter((time) => time >= dayAgo).length;
      if (today >= MAX_CARDS_PER_DAY || rows.size >= MAX_CARDS_STORED) return "full";
      made.push(new Date(clock()).toISOString());
      rows.set(row.id, {
        ...structuredClone(row),
        status: "uploading",
        created_at: new Date(clock()).toISOString(),
        published_at: null,
        audio_bytes: null,
        duration: null,
        pattern: null,
      });
      return "inserted";
    },
    async uploadUrl(path) {
      step("uploadUrl");
      return `https://storage.test/upload/${path}?token=up`;
    },
    async findForOwner(id, tokenHash) {
      step("findForOwner");
      const row = rows.get(id);
      if (!row || row.owner_token_hash !== tokenHash) return null;
      return { id: row.id, status: row.status, audio_path: row.audio_path, lines: row.lines };
    },
    async downloadAudio(path) {
      step("downloadAudio");
      return objects.get(path) ?? null;
    },
    async publish(id, tokenHash, values) {
      step("publish");
      const row = rows.get(id);
      if (!row || row.owner_token_hash !== tokenHash || row.status !== "uploading") return null;
      Object.assign(row, { status: "published" }, structuredClone(values));
      return publicRow(row);
    },
    async addTranslations(id, tokenHash, lines) {
      step("addTranslations");
      const row = rows.get(id);
      if (!row || row.owner_token_hash !== tokenHash || row.status !== "published") return null;
      row.lines = structuredClone(lines);
      return publicRow(row);
    },
    async findPublished(id) {
      step("findPublished");
      const row = rows.get(id);
      return row && row.status === "published" ? publicRow(row) : null;
    },
    async publishedAudioPath(id) {
      step("publishedAudioPath");
      const row = rows.get(id);
      return row && row.status === "published" ? row.audio_path : null;
    },
    async audioLink(path) {
      step("audioLink");
      return `https://storage.test/sign/${path}?token=down`;
    },
    async removeAudio(paths) {
      step("removeAudio");
      for (const path of paths) {
        objects.delete(path);
        storedAt.delete(path);
      }
    },
    async blockUpload(path) {
      step("blockUpload");
      objects.set(path, EMPTY_WAV);
      storedAt.set(path, clock());
    },
    async audioFiles(limit) {
      step("audioFiles");
      return [...objects.keys()]
        .filter((path) => /^cards\/[0-9a-f-]{36}\.wav$/.test(path))
        .map((path) => ({ id: path.slice(6, -4), path, createdAt: storedAt.get(path) ?? 0 }))
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, limit);
    },
    async existingIds(ids) {
      step("existingIds");
      return new Set(ids.filter((id) => rows.has(id)));
    },
    async deleteRow(id, tokenHash) {
      step("deleteRow");
      const row = rows.get(id);
      if (!row || row.owner_token_hash !== tokenHash) return false;
      rows.delete(id);
      return true;
    },
    async staleUploads(beforeIso, limit) {
      step("staleUploads");
      return [...rows.values()]
        .filter((row) => row.status === "uploading" && row.created_at < beforeIso)
        .slice(0, limit)
        .map((row) => ({ id: row.id, audio_path: row.audio_path }));
    },
    async deleteStale(ids, beforeIso) {
      step("deleteStale");
      const deleted: { id: string; audio_path: string }[] = [];
      for (const id of ids) {
        const row = rows.get(id);
        if (row && row.status === "uploading" && row.created_at < beforeIso) {
          rows.delete(id);
          deleted.push({ id, audio_path: row.audio_path });
        }
      }
      return deleted;
    },
  };
  // What the browser does with an upload link: it cannot replace a file.
  const browserPut = (path: string, bytes: Uint8Array): boolean => {
    if (objects.has(path)) return false;
    objects.set(path, bytes);
    storedAt.set(path, clock());
    return true;
  };
  return { store, rows, made, objects, storedAt, calls, failures, browserPut };
}

const NOW = Date.parse("2026-12-14T10:00:00.000Z");

function setup(
  options: { store?: boolean; translator?: Translator | null; samplesBaseUrl?: string | null } = {},
) {
  let now = NOW;
  const fake = fakeStore(() => now);
  const translated: string[][] = [];
  const translator: Translator | null =
    options.translator !== undefined
      ? options.translator
      : async (lines) => {
          translated.push(lines);
          return lines.map((line) => `EN(${line})`);
        };
  let ids = 0;
  const logs: string[] = [];
  const handlers = createCardHandlers({
    store: options.store === false ? null : fake.store,
    translator,
    createLimiter: new FixedWindowLimiter(CREATE_LIMIT_PER_ADDRESS, CREATE_WINDOW_MS),
    samplesBaseUrl:
      options.samplesBaseUrl !== undefined ? options.samplesBaseUrl : "https://samples.test/web/",
    now: () => now,
    newId: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, "0")}`,
    newToken: newOwnerToken,
    log: (text) => logs.push(text),
  });
  return {
    handlers,
    ...fake,
    translated,
    logs,
    advance(ms: number) {
      now += ms;
    },
  };
}

type Setup = ReturnType<typeof setup>;

// Stores published cards made at the time given, straight into the table.
let earlierCards = 0;
function storeEarlierCards(t: Setup, count: number, at: number) {
  for (let n = 0; n < count; n++) {
    const i = (earlierCards += 1);
    const id = `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const time = new Date(at).toISOString();
    t.made.push(time);
    t.rows.set(id, {
      id,
      consent_given: true,
      consent_version: "1",
      consent_language: "ar",
      owner_token_hash: String(i).padStart(64, "0"),
      kind: "person",
      speaker_name: "Earlier",
      offer: null,
      place: "Liwa",
      whatsapp: null,
      model_id: "parthbtw/rawi-emirati-asr",
      lines: [],
      terms: [],
      audio_path: `cards/${id}.wav`,
      status: "published",
      created_at: time,
      published_at: time,
      audio_bytes: 44,
      duration: 1,
      pattern: { version: 1, columns: [] },
    });
  }
}

const ORIGIN = "https://rawi.example";

function request(
  path: string,
  init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = {
    host: "rawi.example",
    origin: ORIGIN,
    "x-forwarded-for": "203.0.113.7",
  };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.token !== undefined) headers.authorization = `Bearer ${init.token}`;
  Object.assign(headers, init.headers);
  return new Request(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body:
      init.body === undefined
        ? undefined
        : typeof init.body === "string"
          ? init.body
          : JSON.stringify(init.body),
  });
}

function cardBody(overrides: Record<string, unknown> = {}) {
  return {
    consent: { given: true, version: "1", language: "ar" },
    speaker_name: " Umm Saeed ",
    place: "Liwa",
    whatsapp: "050 123 4567",
    model_id: "parthbtw/rawi-emirati-asr",
    lines: [
      { id: 0, start: 0.3, end: 1.5, text_ar: "العريس لبس البشت.", model_text_ar: "العريس لبس البشت." },
      { id: 1, start: 1.6, end: 2.8, text_ar: "الصالونة غدانا.", model_text_ar: "الصالونه غدانا." },
    ],
    ...overrides,
  };
}

// A recording with three loud stretches and quiet between them.
function recording(seconds: number, rate = 16000): Int16Array {
  const samples = new Int16Array(Math.round(seconds * rate));
  const bursts = [
    [0.3, 0.9, 8000],
    [1.2, 1.6, 3000],
    [2.0, 2.7, 12000],
  ];
  for (let i = 0; i < samples.length; i++) {
    const time = i / rate;
    const burst = bursts.find(([from, to]) => time >= from && time < to);
    samples[i] = (i % 40 < 20 ? 1 : -1) * (burst ? burst[2] : 40);
  }
  return samples;
}

function stereoWav(samples: Int16Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 4);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 4, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 4, true);
  samples.forEach((value, index) => {
    view.setInt16(44 + index * 4, value, true);
    view.setInt16(46 + index * 4, value, true);
  });
  return bytes;
}

async function errorCode(response: Response): Promise<string> {
  return ((await response.json()) as CardErrorBody).error.code;
}

async function createCard(t: Setup, overrides: Record<string, unknown> = {}) {
  const response = await t.handlers.create(
    request("/api/cards", { method: "POST", body: cardBody(overrides) }),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as CreateCardResponse;
}

// What the browser does with the upload link. False when it is refused.
function upload(t: Setup, card: CreateCardResponse, bytes: Uint8Array): boolean {
  return t.browserPut(`cards/${card.id}.wav`, bytes);
}

function publish(t: Setup, card: CreateCardResponse, token = card.owner_token) {
  return t.handlers.publish(
    request(`/api/cards/${card.id}/publish`, { method: "POST", token }),
    card.id,
  );
}

async function publishedCard(t: Setup, overrides: Record<string, unknown> = {}) {
  const card = await createCard(t, overrides);
  upload(t, card, encodeWav(recording(3), 16000));
  const response = await publish(t, card);
  expect(response.status).toBe(200);
  return { card, published: (await response.json()) as PublicCard };
}

describe("POST /api/cards", () => {
  it("saves nothing without consent", async () => {
    const t = setup();
    const response = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody({ consent: undefined }) }),
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("consent_required");
    expect(t.calls).toEqual([]);
    expect(t.rows.size).toBe(0);
  });

  it("stores the card with the token's hash, never the token, and answers an upload link", async () => {
    const t = setup();
    const response = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const created = (await response.json()) as CreateCardResponse;
    expect(created.owner_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.upload).toEqual({
      url: `https://storage.test/upload/cards/${created.id}.wav?token=up`,
      method: "PUT",
      content_type: "audio/wav",
    });
    expect(created.delete_path).toBe(`/card/${created.id}/delete#${created.owner_token}`);

    const row = t.rows.get(created.id) as Row;
    expect(row).toMatchObject({
      status: "uploading",
      consent_given: true,
      consent_version: "1",
      consent_language: "ar",
      owner_token_hash: await hashOwnerToken(created.owner_token),
      kind: "person",
      speaker_name: "Umm Saeed",
      offer: null,
      place: "Liwa",
      whatsapp: "971501234567",
      audio_path: `cards/${created.id}.wav`,
      terms: ["bisht", "saloona"],
    });
    expect(row.lines.map((line) => line.terms)).toEqual([["bisht"], ["saloona"]]);
    expect(row.lines.map((line) => line.translations)).toEqual([{}, {}]);
    expect(JSON.stringify(row)).not.toContain(created.owner_token);
    // The recording goes straight to storage later; nothing is stored yet.
    expect(t.objects.size).toBe(0);
  });

  it("stores a stall card with the business name, what it sells and the stall consent text", async () => {
    const t = setup();
    const response = await t.handlers.create(
      request("/api/cards", {
        method: "POST",
        body: cardBody({
          consent: { given: true, version: "stall-1", language: "en" },
          kind: "stall",
          speaker_name: " Example date stall ",
          offer: " Fresh dates ",
          whatsapp: null,
        }),
      }),
    );
    expect(response.status).toBe(201);
    const created = (await response.json()) as CreateCardResponse;
    expect(t.rows.get(created.id)).toMatchObject({
      status: "uploading",
      consent_version: "stall-1",
      consent_language: "en",
      kind: "stall",
      speaker_name: "Example date stall",
      offer: "Fresh dates",
      place: "Liwa",
      whatsapp: null,
    });
  });

  it("stores nothing for a stall card without what it sells or with the person consent text", async () => {
    const t = setup();
    for (const overrides of [
      { consent: { given: true, version: "stall-1", language: "en" }, kind: "stall" },
      { consent: { given: true, version: "1", language: "en" }, kind: "stall", offer: "Dates" },
      { offer: "Dates" },
    ]) {
      const response = await t.handlers.create(
        request("/api/cards", { method: "POST", body: cardBody(overrides) }),
      );
      expect(response.status).toBe(400);
    }
    expect(t.rows.size).toBe(0);
  });

  it("refuses calls from other sites, bodies that are not JSON and bodies that are too large", async () => {
    const t = setup();
    const crossSite = await t.handlers.create(
      request("/api/cards", {
        method: "POST",
        body: cardBody(),
        headers: { origin: "https://other.example" },
      }),
    );
    expect(crossSite.status).toBe(403);
    const text = await t.handlers.create(
      request("/api/cards", {
        method: "POST",
        body: cardBody(),
        headers: { "content-type": "text/plain" },
      }),
    );
    expect(text.status).toBe(400);
    const large = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody({ place: "x".repeat(70_000) }) }),
    );
    expect(large.status).toBe(413);
    expect(await errorCode(large)).toBe("request_too_large");
    expect(t.calls).toEqual([]);
  });

  it("answers 503 when Supabase is not set up", async () => {
    const t = setup({ store: false });
    const response = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("cards_unavailable");
  });

  it("limits new cards from one address, and opens again after the window", async () => {
    const t = setup();
    for (let i = 0; i < CREATE_LIMIT_PER_ADDRESS; i++) await createCard(t);
    const refused = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(refused.status).toBe(429);
    expect(await errorCode(refused)).toBe("rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    const other = await t.handlers.create(
      request("/api/cards", {
        method: "POST",
        body: cardBody(),
        headers: { "x-forwarded-for": "198.51.100.9" },
      }),
    );
    expect(other.status).toBe(201);
    t.advance(CREATE_WINDOW_MS);
    await createCard(t);
  });

  it("counts every request from one address, also requests that arrive together", async () => {
    const t = setup();
    const responses = await Promise.all(
      Array.from({ length: CREATE_LIMIT_PER_ADDRESS + 5 }, () =>
        t.handlers.create(request("/api/cards", { method: "POST", body: cardBody() })),
      ),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(CREATE_LIMIT_PER_ADDRESS);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    expect(t.rows.size).toBe(CREATE_LIMIT_PER_ADDRESS);
  });

  it("stops taking cards at the daily cap and at the stored cap", async () => {
    const t = setup();
    t.store.countSince = async () => MAX_CARDS_PER_DAY;
    const daily = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(daily.status).toBe(429);
    expect(await errorCode(daily)).toBe("cards_full");
    t.store.countSince = async () => 0;
    t.store.countAll = async () => MAX_CARDS_STORED;
    const stored = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(await errorCode(stored)).toBe("cards_full");
    expect(t.rows.size).toBe(0);
  });

  it("does not make room under the daily cap when cards are deleted", async () => {
    const t = setup();
    storeEarlierCards(t, MAX_CARDS_PER_DAY - 1, NOW - 60_000);
    for (const id of [...t.rows.keys()]) t.rows.delete(id);
    const last = await createCard(t);
    expect(
      (
        await t.handlers.remove(
          request(`/api/cards/${last.id}`, { method: "DELETE", token: last.owner_token }),
          last.id,
        )
      ).status,
    ).toBe(204);
    expect(t.rows.size).toBe(0);
    // The quick count finds the day full, and so does the database.
    const refused = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(refused.status).toBe(429);
    expect(await errorCode(refused)).toBe("cards_full");
    t.store.countSince = async () => 0;
    const stillRefused = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(await errorCode(stillRefused)).toBe("cards_full");
    expect(t.rows.size).toBe(0);
    // A day after those cards were made, there is room again.
    t.advance(DAY_MS);
    await createCard(t);
  });

  it("refuses cards past the caps that the database refuses, when the quick count found room", async () => {
    const t = setup();
    // Cards made together all count before any of them is stored, so the
    // count before the insert finds room for each.
    t.store.countSince = async () => 0;
    t.store.countAll = async () => 0;
    storeEarlierCards(t, MAX_CARDS_PER_DAY - 1, NOW - 60_000);
    const today = await Promise.all(
      Array.from({ length: 3 }, () =>
        t.handlers.create(request("/api/cards", { method: "POST", body: cardBody() })),
      ),
    );
    expect(today.map((response) => response.status).sort()).toEqual([201, 429, 429]);
    for (const response of today.filter((answer) => answer.status === 429)) {
      expect(await errorCode(response)).toBe("cards_full");
    }
    expect(t.rows.size).toBe(MAX_CARDS_PER_DAY);

    // Cards from earlier days count toward the cap on cards stored in all.
    const full = setup();
    full.store.countSince = async () => 0;
    full.store.countAll = async () => 0;
    storeEarlierCards(full, MAX_CARDS_STORED, NOW - 2 * DAY_MS);
    const stored = await full.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(stored.status).toBe(429);
    expect(await errorCode(stored)).toBe("cards_full");
    expect(full.rows.size).toBe(MAX_CARDS_STORED);
    expect([...t.logs, ...full.logs]).toEqual([]);
  });

  it("removes cards that never finished uploading, and carries on if that fails", async () => {
    const t = setup();
    const old = await createCard(t);
    upload(t, old, encodeWav(recording(3), 16000));
    t.advance(STALE_UPLOAD_MS + 1);
    const fresh = await createCard(t);
    expect(t.rows.has(old.id)).toBe(false);
    expect(t.objects.has(`cards/${old.id}.wav`)).toBe(false);
    expect(t.rows.has(fresh.id)).toBe(true);

    t.failures.staleUploads = new Error("database down");
    await createCard(t);
    expect(t.logs.join("\n")).toContain("cleaning up old uploads failed");
  });

  it("keeps the recording of a card published while old uploads are cleaned up", async () => {
    const t = setup();
    const late = await createCard(t);
    upload(t, late, encodeWav(recording(3), 16000));
    const forgotten = await createCard(t);
    upload(t, forgotten, encodeWav(recording(3), 16000));
    t.advance(STALE_UPLOAD_MS + 1);
    // The owner of the first card publishes it just after the clean up
    // found both cards.
    const find = t.store.staleUploads;
    t.store.staleUploads = async (before, limit) => {
      const found = await find(before, limit);
      expect(found.map((card) => card.id)).toEqual([late.id, forgotten.id]);
      expect((await publish(t, late)).status).toBe(200);
      return found;
    };
    await createCard(t);
    expect(t.rows.get(late.id)?.status).toBe("published");
    expect(t.objects.has(`cards/${late.id}.wav`)).toBe(true);
    const played = await t.handlers.audio(request(`/api/cards/${late.id}/audio`), late.id);
    expect(played.status).toBe(302);
    expect(t.rows.has(forgotten.id)).toBe(false);
    expect(t.objects.has(`cards/${forgotten.id}.wav`)).toBe(false);
    expect(t.logs).toEqual([]);
  });

  it("removes recordings left with no card once their upload link has stopped working", async () => {
    const t = setup();
    const kept = await publishedCard(t);
    const deleted = await publishedCard(t);
    await t.handlers.remove(
      request(`/api/cards/${deleted.card.id}`, { method: "DELETE", token: deleted.card.owner_token }),
      deleted.card.id,
    );
    // A file with no card, stored with a link that worked until a moment ago.
    t.browserPut("cards/00000000-0000-4000-8000-00000000ffff.wav", encodeWav(recording(3), 16000));
    const path = (card: CreateCardResponse) => `cards/${card.id}.wav`;

    // While the upload links could still work, every file stays.
    t.advance(UPLOAD_LINK_MS);
    await createCard(t);
    expect(t.objects.size).toBe(3);

    // Once they cannot, files with no card go and the card's own file stays.
    t.advance(ORPHAN_AUDIO_AGE_MS - UPLOAD_LINK_MS + 1);
    const newest = await createCard(t);
    expect([...t.objects.keys()]).toEqual([path(kept.card)]);
    expect(t.rows.has(kept.card.id)).toBe(true);
    expect(t.rows.has(newest.id)).toBe(true);
    expect(t.logs).toEqual([]);
  });

  it("looks for recordings with no card at most every 10 minutes, and carries on if that fails", async () => {
    const t = setup();
    const look = () => t.calls.filter((name) => name === "audioFiles").length;
    await createCard(t);
    await createCard(t);
    expect(look()).toBe(1);
    t.advance(ORPHAN_SWEEP_EVERY_MS);
    t.failures.audioFiles = new Error("storage down");
    expect((await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    )).status).toBe(201);
    expect(look()).toBe(2);
    expect(t.logs.join("\n")).toContain("removing recordings without a card failed");
  });

  it("answers 502 when the database or storage fails, and leaves no half card behind", async () => {
    const t = setup();
    t.failures.countAll = new Error("down");
    const counting = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(counting.status).toBe(502);
    expect(await errorCode(counting)).toBe("database_failed");
    delete t.failures.countAll;

    t.failures.insert = new Error("down");
    const inserting = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(await errorCode(inserting)).toBe("database_failed");
    delete t.failures.insert;

    t.failures.uploadUrl = new Error("down");
    const linking = await t.handlers.create(
      request("/api/cards", { method: "POST", body: cardBody() }),
    );
    expect(linking.status).toBe(502);
    expect(await errorCode(linking)).toBe("storage_failed");
    expect(t.rows.size).toBe(0);
  });
});

describe("POST /api/cards/{id}/publish", () => {
  it("weaves the pattern from the uploaded recording, adds English and makes the card public", async () => {
    const t = setup();
    const card = await createCard(t);
    const samples = recording(3);
    const bytes = encodeWav(samples, 16000);
    upload(t, card, bytes);
    const response = await publish(t, card);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const published = (await response.json()) as PublicCard;
    expect(published).toMatchObject({
      id: card.id,
      example: false,
      voice: null,
      published_at: "2026-12-14T10:00:00.000Z",
      speaker_name: "Umm Saeed",
      place: "Liwa",
      whatsapp: "971501234567",
      model_id: "parthbtw/rawi-emirati-asr",
      duration: 3,
      terms: ["bisht", "saloona"],
      audio_url: `/api/cards/${card.id}/audio`,
    });
    expect(published.pattern).toEqual(wovenPattern(samples, 16000));
    expect(published.pattern.columns.some((height) => height > 0)).toBe(true);
    expect(published.lines.map((line) => line.translations.en)).toEqual([
      "EN(العريس لبس البشت.)",
      "EN(الصالونة غدانا.)",
    ]);
    expect(published.lines.map((line) => line.edited)).toEqual([false, true]);
    expect(t.translated).toEqual([["العريس لبس البشت.", "الصالونة غدانا."]]);
    expect(t.rows.get(card.id)).toMatchObject({ status: "published", audio_bytes: bytes.length });
  });

  it("gives the same pattern for the same recording on every card", async () => {
    const t = setup();
    const first = await publishedCard(t);
    const second = await publishedCard(t);
    expect(second.published.pattern).toEqual(first.published.pattern);
  });

  it("answers again with the card when it is already published, without redoing the work", async () => {
    const t = setup();
    const { card, published } = await publishedCard(t);
    const downloads = t.calls.filter((name) => name === "downloadAudio").length;
    const again = await publish(t, card);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(published);
    expect(t.calls.filter((name) => name === "downloadAudio").length).toBe(downloads);
    expect(t.translated).toHaveLength(1);
  });

  it("publishes a card once when two requests race", async () => {
    const t = setup();
    const card = await createCard(t);
    upload(t, card, encodeWav(recording(3), 16000));
    const [a, b] = await Promise.all([publish(t, card), publish(t, card)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const [first, second] = [(await a.json()) as PublicCard, (await b.json()) as PublicCard];
    expect(second.id).toBe(first.id);
    expect(second.pattern).toEqual(first.pattern);
    expect(t.calls.filter((name) => name === "addTranslations")).toHaveLength(1);
  });

  it("translates a card once, however many publish requests arrive together", async () => {
    let calls = 0;
    const t = setup({
      // A translator that takes a while, like the real one.
      translator: async (lines) => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        return lines.map((line) => `EN(${line})`);
      },
    });
    const card = await createCard(t);
    upload(t, card, encodeWav(recording(3), 16000));
    // Hold every request at the download until all ten have read the card
    // as not yet published, so they all reach the switch to published
    // together and nine of them lose it.
    const REQUESTS = 10;
    let arrived = 0;
    let release = () => {};
    const allArrived = new Promise<void>((resolve) => (release = resolve));
    const download = t.store.downloadAudio.bind(t.store);
    t.store.downloadAudio = async (path) => {
      arrived += 1;
      if (arrived === REQUESTS) release();
      await allArrived;
      return download(path);
    };
    const switched: boolean[] = [];
    const switchToPublished = t.store.publish.bind(t.store);
    t.store.publish = async (id, tokenHash, values) => {
      const row = await switchToPublished(id, tokenHash, values);
      switched.push(row !== null);
      return row;
    };
    const responses = await Promise.all(Array.from({ length: REQUESTS }, () => publish(t, card)));
    expect(responses.map((response) => response.status)).toEqual(new Array(REQUESTS).fill(200));
    expect(switched.filter(Boolean)).toHaveLength(1);
    expect(switched).toHaveLength(REQUESTS);
    expect(calls).toBe(1);
    // The card everyone reads now has the English lines.
    const read = (await (await t.handlers.read(request(`/api/cards/${card.id}`), card.id)).json()) as PublicCard;
    expect(read.lines.map((line) => line.translations.en)).toEqual([
      "EN(العريس لبس البشت.)",
      "EN(الصالونة غدانا.)",
    ]);
    // A publish after that answers the same card and translates nothing.
    const again = (await (await publish(t, card)).json()) as PublicCard;
    expect(again).toEqual(read);
    expect(calls).toBe(1);
  });

  it("makes the card public in Arabic before it asks for English", async () => {
    let seenDuringTranslation: string | undefined;
    const t = setup({
      translator: async (lines) => {
        seenDuringTranslation = t.rows.values().next().value?.status;
        return lines.map((line) => `EN(${line})`);
      },
    });
    await publishedCard(t);
    expect(seenDuringTranslation).toBe("published");
  });

  it("keeps the card in Arabic when the English cannot be saved", async () => {
    const t = setup();
    t.failures.addTranslations = new Error("down");
    const { published } = await publishedCard(t);
    expect(published.lines.map((line) => line.translations)).toEqual([{}, {}]);
    expect(t.logs.join("\n")).toContain("saving the English lines failed");
  });

  it("answers 404 when the owner deletes the card while it is being translated", async () => {
    const made: { card?: CreateCardResponse } = {};
    const t = setup({
      translator: async (lines) => {
        const owned = made.card as CreateCardResponse;
        const deleted = await t.handlers.remove(
          request(`/api/cards/${owned.id}`, { method: "DELETE", token: owned.owner_token }),
          owned.id,
        );
        expect(deleted.status).toBe(204);
        return lines.map((line) => `EN(${line})`);
      },
    });
    const card = await createCard(t);
    made.card = card;
    upload(t, card, encodeWav(recording(3), 16000));
    const response = await publish(t, card);
    expect(response.status).toBe(404);
    expect(t.rows.has(card.id)).toBe(false);
  });

  it("needs the owner's token, and gives nothing away without it", async () => {
    const t = setup();
    const card = await createCard(t);
    upload(t, card, encodeWav(recording(3), 16000));
    const missing = await t.handlers.publish(
      request(`/api/cards/${card.id}/publish`, { method: "POST" }),
      card.id,
    );
    expect(missing.status).toBe(401);
    const wrong = await publish(t, card, newOwnerToken());
    expect(wrong.status).toBe(404);
    const badId = await t.handlers.publish(
      request("/api/cards/x/publish", { method: "POST", token: card.owner_token }),
      "not-a-card",
    );
    expect(badId.status).toBe(404);
    const crossSite = await t.handlers.publish(
      request(`/api/cards/${card.id}/publish`, {
        method: "POST",
        token: card.owner_token,
        headers: { origin: "https://other.example" },
      }),
      card.id,
    );
    expect(crossSite.status).toBe(403);
    expect(t.rows.get(card.id)?.status).toBe("uploading");
  });

  it("waits for the recording to arrive", async () => {
    const t = setup();
    const card = await createCard(t);
    const response = await publish(t, card);
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("audio_missing");
  });

  it("refuses a recording the card recorder would not write, and removes it", async () => {
    const bad: [string, Uint8Array, Record<string, unknown>?][] = [
      ["44.1 kHz", encodeWav(recording(3, 44100), 44100)],
      ["stereo", stereoWav(recording(3), 16000)],
      ["too short", encodeWav(recording(0.5), 16000)],
      ["too long", encodeWav(recording(61), 16000)],
      ["not a WAV", new TextEncoder().encode("this is not audio")],
      [
        "captions past the end",
        encodeWav(recording(3), 16000),
        {
          lines: [{ id: 0, start: 0.3, end: 4.5, text_ar: "كلام", model_text_ar: "كلام" }],
        },
      ],
    ];
    for (const [reason, bytes, overrides] of bad) {
      const t = setup();
      const card = await createCard(t, overrides);
      upload(t, card, bytes);
      const response = await publish(t, card);
      expect(response.status, reason).toBe(422);
      expect(await errorCode(response), reason).toBe("audio_invalid");
      expect(t.objects.has(`cards/${card.id}.wav`), reason).toBe(false);
      expect(t.rows.get(card.id)?.status, reason).toBe("uploading");
    }
  });

  it("publishes Arabic only when translation fails or is not set up", async () => {
    const failing = setup({
      translator: async () => {
        throw new Error("OpenAI is down");
      },
    });
    const { published } = await publishedCard(failing);
    expect(published.lines.map((line) => line.translations)).toEqual([{}, {}]);
    expect(failing.logs.join("\n")).toContain("translating a card failed");

    const none = setup({ translator: null });
    const plain = await publishedCard(none);
    expect(plain.published.lines.map((line) => line.translations)).toEqual([{}, {}]);
  });

  it("answers 502 when storage or the database fails", async () => {
    const t = setup();
    const card = await createCard(t);
    upload(t, card, encodeWav(recording(3), 16000));
    t.failures.downloadAudio = new Error("down");
    expect(await errorCode(await publish(t, card))).toBe("storage_failed");
    delete t.failures.downloadAudio;
    t.failures.publish = new Error("down");
    expect(await errorCode(await publish(t, card))).toBe("database_failed");
    delete t.failures.publish;
    expect((await publish(t, card)).status).toBe(200);
  });
});

describe("GET /api/cards/{id}", () => {
  it("shows a published card without anything private", async () => {
    const t = setup();
    const { card, published } = await publishedCard(t);
    const response = await t.handlers.read(request(`/api/cards/${card.id}`), card.id);
    expect(response.status).toBe(200);
    const read = (await response.json()) as PublicCard;
    expect(read).toEqual(published);
    expect(Object.keys(read).sort()).toEqual(
      [
        "audio_url",
        "duration",
        "example",
        "id",
        "kind",
        "lines",
        "model_id",
        "offer",
        "pattern",
        "place",
        "published_at",
        "speaker_name",
        "terms",
        "voice",
        "whatsapp",
      ].sort(),
    );
    expect(Object.keys(read.lines[0]).sort()).toEqual(
      ["edited", "end", "id", "start", "terms", "text_ar", "translations"].sort(),
    );
    expect(JSON.stringify(read)).not.toContain(card.owner_token);
  });

  it("shows a stall card as a stall card, with what it sells", async () => {
    const t = setup();
    const { card, published } = await publishedCard(t, {
      consent: { given: true, version: "stall-1", language: "ar" },
      kind: "stall",
      speaker_name: "Example date stall",
      offer: "Fresh dates",
    });
    expect(published).toMatchObject({ kind: "stall", offer: "Fresh dates", speaker_name: "Example date stall" });
    const response = await t.handlers.read(request(`/api/cards/${card.id}`), card.id);
    const read = (await response.json()) as PublicCard;
    expect(read).toMatchObject({ kind: "stall", offer: "Fresh dates", place: "Liwa" });
    const person = await publishedCard(t);
    expect(person.published).toMatchObject({ kind: "person", offer: null });
  });

  it("reads only the database, never the speech service or the translator", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    const before = t.translated.length;
    t.calls.length = 0;
    await t.handlers.read(request(`/api/cards/${card.id}`), card.id);
    expect(t.calls).toEqual(["findPublished"]);
    expect(t.translated).toHaveLength(before);
  });

  it("keeps a card hidden until it is published, and 404s for unknown ids", async () => {
    const t = setup();
    const card = await createCard(t);
    expect((await t.handlers.read(request(`/api/cards/${card.id}`), card.id)).status).toBe(404);
    const unknown = "00000000-0000-4000-8000-999999999999";
    expect((await t.handlers.read(request(`/api/cards/${unknown}`), unknown)).status).toBe(404);
    expect((await t.handlers.read(request("/api/cards/x"), "../secret")).status).toBe(404);
  });

  it("serves the example card from saved data, even without Supabase", async () => {
    const t = setup({ store: false });
    const response = await t.handlers.read(
      request("/api/cards/example-heritage-2"),
      "example-heritage-2",
    );
    expect(response.status).toBe(200);
    const example = (await response.json()) as PublicCard;
    expect(example.example).toBe(true);
    expect(example.voice).toMatch(/computer voice/i);
    expect(example.audio_url).toBe("https://samples.test/web/heritage-2.wav");
    const missing = "00000000-0000-4000-8000-000000000001";
    expect((await t.handlers.read(request(`/api/cards/${missing}`), missing)).status).toBe(503);
  });
});

describe("findCard, for the card page", () => {
  it("finds published cards and examples, and says why it found nothing", async () => {
    const t = setup();
    const { card, published } = await publishedCard(t);
    expect(await t.handlers.findCard(card.id)).toEqual({ found: true, card: published });
    const example = await t.handlers.findCard("example-heritage-2");
    expect(example.found && example.card.example).toBe(true);
    expect(await t.handlers.findCard("example-nothing")).toEqual({ found: false, reason: "not_found" });
    const uploading = await createCard(t);
    expect(await t.handlers.findCard(uploading.id)).toEqual({ found: false, reason: "not_found" });
    t.failures.findPublished = new Error("down");
    expect(await t.handlers.findCard(card.id)).toEqual({ found: false, reason: "failed" });
    expect(t.logs.join("\n")).toContain("reading a card failed");
    const none = setup({ store: false });
    expect(await none.handlers.findCard(card.id)).toEqual({ found: false, reason: "unavailable" });
    expect((await none.handlers.findCard("example-heritage-2")).found).toBe(true);
  });

  it("leaves Next.js's end of a prerender to Next.js, without logging a failed read", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    const ended = await prerenderEnded();
    t.failures.findPublished = ended;
    await expect(t.handlers.findCard(card.id)).rejects.toBe(ended);
    expect(t.logs).toEqual([]);
  });
});

describe("GET /api/cards/{id}/audio", () => {
  it("sends the browser to a short lived link for a published card only", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    const response = await t.handlers.audio(request(`/api/cards/${card.id}/audio`), card.id);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `https://storage.test/sign/cards/${card.id}.wav?token=down`,
    );
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");

    const draft = await createCard(t);
    expect((await t.handlers.audio(request("/"), draft.id)).status).toBe(404);
    expect((await t.handlers.audio(request("/"), "not-a-card")).status).toBe(404);

    t.failures.audioLink = new Error("down");
    expect(await errorCode(await t.handlers.audio(request("/"), card.id))).toBe("storage_failed");
  });

  it("sends example audio to the public sample store", async () => {
    const t = setup();
    const response = await t.handlers.audio(request("/"), "example-heritage-2");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://samples.test/web/heritage-2.wav");
    const without = setup({ samplesBaseUrl: null });
    expect((await without.handlers.audio(request("/"), "example-heritage-2")).status).toBe(404);
  });
});

describe("DELETE /api/cards/{id}", () => {
  function remove(t: Setup, id: string, token?: string, headers?: Record<string, string>) {
    return t.handlers.remove(
      request(`/api/cards/${id}`, { method: "DELETE", token, headers }),
      id,
    );
  }

  it("deletes the card and its recording with the owner's private token", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    const response = await remove(t, card.id, card.owner_token);
    expect(response.status).toBe(204);
    expect(t.rows.size).toBe(0);
    // Only the empty WAV that blocks the old upload link is left.
    expect([...t.objects.entries()]).toEqual([[`cards/${card.id}.wav`, EMPTY_WAV]]);
    expect(EMPTY_WAV).toHaveLength(44);
    expect((await t.handlers.read(request("/"), card.id)).status).toBe(404);
    expect((await t.handlers.audio(request("/"), card.id)).status).toBe(404);
    expect((await remove(t, card.id, card.owner_token)).status).toBe(404);
  });

  it("deletes a card that was never published", async () => {
    const t = setup();
    const card = await createCard(t);
    upload(t, card, encodeWav(recording(3), 16000));
    expect((await remove(t, card.id, card.owner_token)).status).toBe(204);
    expect(t.rows.size).toBe(0);
    expect([...t.objects.values()]).toEqual([EMPTY_WAV]);
  });

  it("leaves the old upload link nothing to store, before or after the upload", async () => {
    const t = setup();
    // Deleted after the upload.
    const { card } = await publishedCard(t);
    expect((await remove(t, card.id, card.owner_token)).status).toBe(204);
    expect(upload(t, card, encodeWav(recording(60), 16000))).toBe(false);
    // Deleted before any upload.
    const early = await createCard(t);
    expect((await remove(t, early.id, early.owner_token)).status).toBe(204);
    expect(upload(t, early, encodeWav(recording(60), 16000))).toBe(false);
    for (const bytes of t.objects.values()) expect(bytes).toEqual(EMPTY_WAV);
  });

  it("still deletes the card when the old upload link cannot be blocked", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    t.failures.blockUpload = new Error("down");
    expect((await remove(t, card.id, card.owner_token)).status).toBe(204);
    expect(t.rows.size).toBe(0);
    expect(t.objects.size).toBe(0);
    expect(t.logs.join("\n")).toContain("blocking the upload link failed");
  });

  it("changes nothing without the right token or from another site", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    expect((await remove(t, card.id)).status).toBe(401);
    expect((await remove(t, card.id, newOwnerToken())).status).toBe(404);
    expect(
      (await remove(t, card.id, card.owner_token, { origin: "https://other.example" })).status,
    ).toBe(403);
    expect(t.rows.size).toBe(1);
    expect(t.objects.size).toBe(1);
  });

  it("keeps the card when the recording cannot be deleted, so the owner can try again", async () => {
    const t = setup();
    const { card } = await publishedCard(t);
    t.failures.removeAudio = new Error("down");
    const failed = await remove(t, card.id, card.owner_token);
    expect(failed.status).toBe(502);
    expect(t.rows.size).toBe(1);
    delete t.failures.removeAudio;
    expect((await remove(t, card.id, card.owner_token)).status).toBe(204);
  });
});

describe("card handlers from the environment", () => {
  it("serve only example cards when Supabase is not configured", async () => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    try {
      const { cardHandlers } = await import("@/lib/voicecard/server");
      const handlers = cardHandlers();
      const id = "00000000-0000-4000-8000-000000000001";
      expect((await handlers.read(request("/"), id)).status).toBe(503);
      expect((await handlers.read(request("/"), "example-heritage-2")).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
