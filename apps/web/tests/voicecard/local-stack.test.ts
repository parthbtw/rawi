// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";
import type { Translator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { createCardHandlers } from "@/lib/voicecard/handlers";
import {
  MAX_CARDS_PER_DAY,
  MAX_CARDS_STORED,
  ORPHAN_AUDIO_AGE_MS,
  STALE_UPLOAD_MS,
} from "@/lib/voicecard/limits";
import { wovenPattern } from "@/lib/voicecard/pattern";
import { EMPTY_WAV, createCardStore } from "@/lib/voicecard/store";
import { createSupabase } from "@/lib/voicecard/supabase";
import { hashOwnerToken, newOwnerToken } from "@/lib/voicecard/token";
import type { CardErrorBody, CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
import { encodeWav } from "@/lib/voicecard/wav";

// The whole card flow against Supabase's own Postgres, PostgREST and Storage
// running locally in Docker, with the cards migration applied. It runs only
// when these are set, and only against a local address, because it writes
// and deletes cards:
//
//   RAWI_SUPABASE_TEST_URL         for example http://127.0.0.1:54321
//   RAWI_SUPABASE_TEST_SECRET_KEY  the local stack's made up secret key
//
// See lib/voicecard/README.md. CI skips this file.

const url = process.env.RAWI_SUPABASE_TEST_URL ?? "";
const secretKey = process.env.RAWI_SUPABASE_TEST_SECRET_KEY ?? "";
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);

const ORIGIN = "https://rawi.example";
const DAY_MS = 24 * 60 * 60 * 1000;
// Marks the cards the test puts straight into the table.
const FILLER_MODEL = "local-test-filler";

function request(
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {},
): Request {
  const headers: Record<string, string> = {
    host: "rawi.example",
    origin: ORIGIN,
    "x-forwarded-for": "203.0.113.7",
  };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.token !== undefined) headers.authorization = `Bearer ${init.token}`;
  return new Request(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function cardBody(overrides: Record<string, unknown> = {}) {
  return {
    consent: { given: true, version: "1", language: "en" },
    speaker_name: "Local test",
    place: "Sandbox",
    whatsapp: "+971 50 123 4567",
    model_id: "parthbtw/rawi-emirati-asr",
    lines: [
      { id: 0, start: 0.3, end: 1.5, text_ar: "العريس لبس البشت.", model_text_ar: "العريس لبس البشت." },
    ],
    ...overrides,
  };
}

function recording(seconds: number, rate = 16000): Int16Array {
  const samples = new Int16Array(Math.round(seconds * rate));
  for (let i = 0; i < samples.length; i++) {
    const loud = i / rate > 0.3 && i / rate < 1.4;
    samples[i] = (i % 40 < 20 ? 1 : -1) * (loud ? 9000 : 30);
  }
  return samples;
}

function handlersAt(offsetMs = 0, translator?: Translator) {
  const store = createCardStore(createSupabase({ url, secretKey }));
  const logs: string[] = [];
  const handlers = createCardHandlers({
    store,
    translator: translator ?? (async (lines) => lines.map((line) => `EN(${line})`)),
    createLimiter: new FixedWindowLimiter(1000, 60_000),
    samplesBaseUrl: null,
    now: () => Date.now() + offsetMs,
    newId: () => crypto.randomUUID(),
    newToken: newOwnerToken,
    log: (text) => logs.push(text),
  });
  return { handlers, store, logs };
}

async function create(
  handlers: ReturnType<typeof handlersAt>["handlers"],
  overrides: Record<string, unknown> = {},
) {
  const response = await handlers.create(
    request("/api/cards", { method: "POST", body: cardBody(overrides) }),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as CreateCardResponse;
}

// What the card recorder does in the browser: one PUT, no key.
function browserUpload(
  card: CreateCardResponse,
  body: Uint8Array<ArrayBuffer>,
  contentType = "audio/wav",
) {
  return fetch(card.upload.url, {
    method: "PUT",
    headers: { "content-type": contentType },
    body,
  });
}

function publish(
  handlers: ReturnType<typeof handlersAt>["handlers"],
  card: CreateCardResponse,
): Promise<Response> {
  return handlers.publish(
    request(`/api/cards/${card.id}/publish`, { method: "POST", token: card.owner_token }),
    card.id,
  );
}

function remove(
  handlers: ReturnType<typeof handlersAt>["handlers"],
  card: CreateCardResponse,
): Promise<Response> {
  return handlers.remove(
    request(`/api/cards/${card.id}`, { method: "DELETE", token: card.owner_token }),
    card.id,
  );
}

// Puts cards straight into the table in one insert, to bring it near the
// caps. Each one still passes the table's own check of the caps.
async function addFillers(count: number): Promise<void> {
  if (count <= 0) return;
  const rows = await Promise.all(
    Array.from({ length: count }, async () => {
      const id = crypto.randomUUID();
      return {
        id,
        consent_given: true,
        consent_version: "1",
        consent_language: "en",
        owner_token_hash: await hashOwnerToken(id),
        speaker_name: "Local filler",
        place: "Sandbox",
        model_id: FILLER_MODEL,
        lines: [{ id: 0, start: 0, end: 1, text_ar: "x", model_text_ar: "x" }],
        audio_path: `cards/${id}.wav`,
      };
    }),
  );
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/voice_cards`, {
    method: "POST",
    headers: {
      apikey: secretKey,
      "user-agent": "rawi-web-server",
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify(rows),
  });
  expect(response.status).toBe(201);
}

async function removeFillers(): Promise<void> {
  await createSupabase({ url, secretKey }).remove("voice_cards", {
    model_id: `eq.${FILLER_MODEL}`,
    select: "id",
  });
}

// Every card made leaves its time for the daily cap, also once deleted.
// The tests remove the times of the cards they made, so that runs of this
// file do not fill the local database's day.
async function forgetCreationTimes(sinceIso: string): Promise<void> {
  await createSupabase({ url, secretKey }).remove("voice_card_creations", {
    created_at: `gte.${sinceIso}`,
    select: "created_at",
  });
}

describe.skipIf(!(isLocal && secretKey))("Voice cards on a local Supabase stack", () => {
  const started = new Date().toISOString();
  afterAll(() => forgetCreationTimes(started));

  it("creates, uploads, publishes, reads, plays and deletes a card", async () => {
    const { handlers, store, logs } = handlersAt();
    const card = await create(handlers);
    expect(card.upload.url.startsWith(
      `${url.replace(/\/$/, "")}/storage/v1/object/upload/sign/voice-cards/cards/${card.id}.wav?token=`,
    )).toBe(true);

    const missing = await publish(handlers, card);
    expect(missing.status).toBe(409);

    const samples = recording(2);
    const wav = encodeWav(samples, 16000);
    const uploaded = await browserUpload(card, wav);
    expect(uploaded.status).toBe(200);
    // The link cannot replace a file that is there.
    expect((await browserUpload(card, wav)).ok).toBe(false);

    const published = await publish(handlers, card);
    expect(published.status).toBe(200);
    const shown = (await published.json()) as PublicCard;
    expect(shown.pattern).toEqual(wovenPattern(samples, 16000));
    expect(shown.duration).toBe(2);
    expect(shown.whatsapp).toBe("971501234567");
    expect(shown.lines[0].translations).toEqual({ en: "EN(العريس لبس البشت.)" });
    expect(shown.terms).toEqual(["bisht"]);

    const read = await handlers.read(request(`/api/cards/${card.id}`), card.id);
    expect(await read.json()).toEqual(shown);

    const audio = await handlers.audio(request(`/api/cards/${card.id}/audio`), card.id);
    expect(audio.status).toBe(302);
    const played = await fetch(audio.headers.get("location") as string);
    expect(played.status).toBe(200);
    expect(new Uint8Array(await played.arrayBuffer())).toEqual(wav);

    expect((await remove(handlers, card)).status).toBe(204);
    expect((await handlers.read(request("/"), card.id)).status).toBe(404);
    expect((await handlers.audio(request("/"), card.id)).status).toBe(404);
    // The recording is gone. An empty WAV blocks the old upload link.
    expect(await store.downloadAudio(`cards/${card.id}.wav`)).toEqual(EMPTY_WAV);
    expect(logs).toEqual([]);
  });

  it("stores, publishes, reads and deletes a stall card with what it sells", async () => {
    const { handlers, logs } = handlersAt();
    const card = await create(handlers, {
      consent: { given: true, version: "stall-1", language: "ar" },
      kind: "stall",
      speaker_name: "Local test stall",
      offer: "Fresh dates",
    });
    expect((await browserUpload(card, encodeWav(recording(2), 16000))).status).toBe(200);
    const published = await publish(handlers, card);
    expect(published.status).toBe(200);
    const shown = (await published.json()) as PublicCard;
    expect(shown).toMatchObject({
      kind: "stall",
      offer: "Fresh dates",
      speaker_name: "Local test stall",
      place: "Sandbox",
    });
    const read = await handlers.read(request(`/api/cards/${card.id}`), card.id);
    expect(await read.json()).toEqual(shown);
    expect((await remove(handlers, card)).status).toBe(204);
    expect((await handlers.read(request("/"), card.id)).status).toBe(404);
    expect(logs).toEqual([]);
  });

  it("reads a card made the old way, with no kind, as a person card", async () => {
    const { handlers } = handlersAt();
    const card = await create(handlers);
    expect((await browserUpload(card, encodeWav(recording(2), 16000))).status).toBe(200);
    const shown = (await (await publish(handlers, card)).json()) as PublicCard;
    expect(shown).toMatchObject({ kind: "person", offer: null });
    expect((await remove(handlers, card)).status).toBe(204);
  });

  it("lets the bucket refuse other file types and files over 2 MiB", async () => {
    const { handlers } = handlersAt();
    const card = await create(handlers);
    expect((await browserUpload(card, encodeWav(recording(2), 16000), "text/plain")).ok).toBe(false);
    expect((await browserUpload(card, new Uint8Array(2 * 1024 * 1024 + 1))).ok).toBe(false);
    expect((await remove(handlers, card)).status).toBe(204);
  });

  it("removes a bad recording so the same link can take a good one", async () => {
    const { handlers } = handlersAt();
    const card = await create(handlers);
    expect((await browserUpload(card, encodeWav(recording(2, 44100), 44100))).status).toBe(200);
    expect((await publish(handlers, card)).status).toBe(422);
    expect((await browserUpload(card, encodeWav(recording(2), 16000))).status).toBe(200);
    expect((await publish(handlers, card)).status).toBe(200);
    expect((await remove(handlers, card)).status).toBe(204);
  });

  it("translates a card once when ten publish requests arrive together", async () => {
    let calls = 0;
    const { handlers, logs } = handlersAt(0, async (lines) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return lines.map((line) => `EN(${line})`);
    });
    const card = await create(handlers);
    expect((await browserUpload(card, encodeWav(recording(2), 16000))).status).toBe(200);
    const responses = await Promise.all(Array.from({ length: 10 }, () => publish(handlers, card)));
    expect(responses.map((response) => response.status)).toEqual(new Array(10).fill(200));
    expect(calls).toBe(1);
    const read = (await (await handlers.read(request(`/api/cards/${card.id}`), card.id)).json()) as PublicCard;
    expect(read.lines[0].translations).toEqual({ en: "EN(العريس لبس البشت.)" });
    expect(logs).toEqual([]);
    expect((await remove(handlers, card)).status).toBe(204);
  });

  it("leaves a deleted card's upload link nothing to store, and later removes files with no card", async () => {
    const now = handlersAt();
    const kept = await create(now.handlers);
    expect((await browserUpload(kept, encodeWav(recording(2), 16000))).status).toBe(200);
    expect((await publish(now.handlers, kept)).status).toBe(200);

    const gone = await create(now.handlers);
    expect((await browserUpload(gone, encodeWav(recording(2), 16000))).status).toBe(200);
    expect((await publish(now.handlers, gone)).status).toBe(200);
    expect((await remove(now.handlers, gone)).status).toBe(204);
    // The old link still has time left, but the path holds an empty WAV.
    const refused = await browserUpload(gone, new Uint8Array(2 * 1024 * 1024));
    expect(refused.ok).toBe(false);
    expect(await refused.text()).toContain("KeyAlreadyExists");
    const left = await now.store.downloadAudio(`cards/${gone.id}.wav`);
    expect(left).toHaveLength(44);

    // A card deleted before its upload leaves the same block.
    const early = await create(now.handlers);
    expect((await remove(now.handlers, early)).status).toBe(204);
    expect((await browserUpload(early, encodeWav(recording(2), 16000))).ok).toBe(false);

    // Once the links have stopped working, the next new card removes the
    // files with no card and keeps the card that still exists.
    const later = handlersAt(ORPHAN_AUDIO_AGE_MS + 60_000);
    const fresh = await create(later.handlers);
    const files = (await later.store.audioFiles(1000)).map((file) => file.id);
    expect(files).toContain(kept.id);
    expect(files).not.toContain(gone.id);
    expect(files).not.toContain(early.id);
    expect(await later.store.downloadAudio(`cards/${kept.id}.wav`)).toHaveLength(64044);
    expect(later.logs).toEqual([]);

    expect((await remove(later.handlers, kept)).status).toBe(204);
    expect((await remove(later.handlers, fresh)).status).toBe(204);
  });

  it("lets one card through when ten arrive together for the last place", async () => {
    const { handlers, store, logs } = handlersAt();
    const { countSince, countAll } = store;
    const room = async () =>
      Math.min(
        MAX_CARDS_PER_DAY - (await countSince(new Date(Date.now() - DAY_MS).toISOString())),
        MAX_CARDS_STORED - (await countAll()),
      );
    const free = await room();
    expect(free, "the local database has no room for a new card").toBeGreaterThan(0);
    const testStarted = new Date().toISOString();
    // The quick count before the insert finds room for every request, as
    // it can when requests arrive together, so only the database can refuse.
    store.countSince = async () => 0;
    store.countAll = async () => 0;
    const made: CreateCardResponse[] = [];
    try {
      await addFillers(free - 1);
      const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
          handlers.create(request("/api/cards", { method: "POST", body: cardBody() })),
        ),
      );
      for (const response of responses) {
        if (response.status === 201) made.push((await response.json()) as CreateCardResponse);
      }
      expect(responses.map((response) => response.status).sort()).toEqual([
        201,
        ...new Array(9).fill(429),
      ]);
      for (const response of responses.filter((answer) => answer.status === 429)) {
        expect(((await response.json()) as CardErrorBody).error.code).toBe("cards_full");
      }
      expect(await room()).toBe(0);
      expect(logs).toEqual([]);
    } finally {
      for (const card of made) await remove(handlers, card);
      await removeFillers();
      await forgetCreationTimes(testStarted);
    }
  });

  it("still counts a deleted card toward the cards made today", async () => {
    const { handlers, store } = handlersAt();
    const since = new Date(Date.now() - DAY_MS).toISOString();
    const before = await store.countSince(since);
    const card = await create(handlers);
    expect((await remove(handlers, card)).status).toBe(204);
    expect(await store.countSince(since)).toBe(before + 1);
  });

  it("keeps the recording of a card published while old uploads are cleaned up", async () => {
    const now = handlersAt();
    const card = await create(now.handlers);
    expect((await browserUpload(card, encodeWav(recording(2), 16000))).status).toBe(200);
    const later = handlersAt(STALE_UPLOAD_MS + 60_000);
    const find = later.store.staleUploads;
    later.store.staleUploads = async (before, limit) => {
      const found = await find(before, limit);
      expect(found.map((row) => row.id)).toContain(card.id);
      // The owner publishes just after the clean up found the card.
      expect((await publish(now.handlers, card)).status).toBe(200);
      return found;
    };
    const fresh = await create(later.handlers);
    expect((await now.handlers.read(request(`/api/cards/${card.id}`), card.id)).status).toBe(200);
    expect(await later.store.downloadAudio(`cards/${card.id}.wav`)).toHaveLength(64044);
    expect(later.logs).toEqual([]);
    expect((await remove(later.handlers, card)).status).toBe(204);
    expect((await remove(later.handlers, fresh)).status).toBe(204);
  });

  it("counts cards and removes uploads that never finished", async () => {
    const now = handlersAt();
    const stale = await create(now.handlers);
    await browserUpload(stale, encodeWav(recording(2), 16000));
    expect(await now.store.countAll()).toBeGreaterThanOrEqual(1);
    expect(await now.store.countSince(new Date(Date.now() - 60_000).toISOString())).toBeGreaterThanOrEqual(1);

    const later = handlersAt(STALE_UPLOAD_MS + 60_000);
    const fresh = await create(later.handlers);
    const hash = await hashOwnerToken(stale.owner_token);
    expect(await later.store.findForOwner(stale.id, hash)).toBeNull();
    expect(await later.store.downloadAudio(`cards/${stale.id}.wav`)).toBeNull();
    expect(later.logs).toEqual([]);
    expect((await remove(later.handlers, fresh)).status).toBe(204);
  });
});
