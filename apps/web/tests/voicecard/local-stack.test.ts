// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { createCardHandlers } from "@/lib/voicecard/handlers";
import { STALE_UPLOAD_MS } from "@/lib/voicecard/limits";
import { wovenPattern } from "@/lib/voicecard/pattern";
import { createCardStore } from "@/lib/voicecard/store";
import { createSupabase } from "@/lib/voicecard/supabase";
import { hashOwnerToken, newOwnerToken } from "@/lib/voicecard/token";
import type { CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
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

function cardBody() {
  return {
    consent: { given: true, version: "1", language: "en" },
    speaker_name: "Local test",
    place: "Sandbox",
    whatsapp: "+971 50 123 4567",
    model_id: "parthbtw/rawi-emirati-asr",
    lines: [
      { id: 0, start: 0.3, end: 1.5, text_ar: "العريس لبس البشت.", model_text_ar: "العريس لبس البشت." },
    ],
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

function handlersAt(offsetMs = 0) {
  const store = createCardStore(createSupabase({ url, secretKey }));
  const logs: string[] = [];
  const handlers = createCardHandlers({
    store,
    translator: async (lines) => lines.map((line) => `EN(${line})`),
    createLimiter: new FixedWindowLimiter(1000, 60_000),
    samplesBaseUrl: null,
    now: () => Date.now() + offsetMs,
    newId: () => crypto.randomUUID(),
    newToken: newOwnerToken,
    log: (text) => logs.push(text),
  });
  return { handlers, store, logs };
}

async function create(handlers: ReturnType<typeof handlersAt>["handlers"]) {
  const response = await handlers.create(request("/api/cards", { method: "POST", body: cardBody() }));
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

describe.skipIf(!(isLocal && secretKey))("Voice cards on a local Supabase stack", () => {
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
    expect(await store.downloadAudio(`cards/${card.id}.wav`)).toBeNull();
    expect(logs).toEqual([]);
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
