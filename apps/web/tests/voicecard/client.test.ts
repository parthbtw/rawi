// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import {
  RETRY_DELAYS_MS,
  createCard,
  deleteCard,
  publishCard,
  publishRecording,
  uploadRecording,
} from "@/lib/voicecard/client";
import { createCardHandlers } from "@/lib/voicecard/handlers";
import type { CardStore } from "@/lib/voicecard/store";
import { newOwnerToken } from "@/lib/voicecard/token";
import type { CreateCardRequest, CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
import { encodeWav } from "@/lib/voicecard/wav";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

// A stand-in for fetch: records each call and answers from a list, where an
// Error stands for a dropped connection.
function fakeFetch(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    // Like fetch, an aborted request fails before it is sent.
    if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body,
    });
    const answer = answers.shift();
    if (answer === undefined) throw new Error("no answer left");
    if (answer instanceof Error) throw answer;
    return answer;
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const cardError = (code: string, status: number) =>
  json({ error: { code, message: `${code} message` } }, status);

const ID = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN = "A".repeat(43);
const CREATED: CreateCardResponse = {
  id: ID,
  owner_token: TOKEN,
  upload: {
    url: `https://storage.test/storage/v1/object/upload/sign/voice-cards/cards/${ID}.wav?token=t`,
    method: "PUT",
    content_type: "audio/wav",
  },
  delete_path: `/card/${ID}/delete#${TOKEN}`,
};
const CARD = { id: ID, example: false } as PublicCard;
const REQUEST: CreateCardRequest = {
  consent: { given: true, version: "1", language: "ar" },
  speaker_name: "Umm Saeed",
  place: "Liwa",
  whatsapp: null,
  model_id: "parthbtw/rawi-emirati-asr",
  lines: [{ id: 0, start: 0.3, end: 1.5, text_ar: "كلام", model_text_ar: "كلام" }],
};
const WAV = new Blob([new Uint8Array(44)], { type: "audio/wav" });

function recorder() {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
}

describe("card client calls", () => {
  it("creates a card with JSON and reads the server's error codes", async () => {
    const { calls, fetchImpl } = fakeFetch(json(CREATED, 201), cardError("consent_required", 400));
    expect(await createCard(REQUEST, { fetchImpl })).toEqual({ ok: true, value: CREATED });
    expect(calls[0]).toMatchObject({ url: "/api/cards", method: "POST" });
    expect(calls[0].headers["content-type"]).toBe("application/json");
    expect(JSON.parse(String(calls[0].body))).toEqual(REQUEST);
    expect(await createCard(REQUEST, { fetchImpl })).toMatchObject({
      ok: false,
      code: "consent_required",
    });
  });

  it("says when the connection dropped or the answer was not ours", async () => {
    const { fetchImpl } = fakeFetch(new TypeError("offline"), new Response("<html>", { status: 504 }));
    expect(await createCard(REQUEST, { fetchImpl })).toMatchObject({ ok: false, code: "network" });
    expect(await createCard(REQUEST, { fetchImpl })).toMatchObject({ ok: false, code: "unexpected" });
  });

  it("uploads the recording with one PUT and accepts a file that is already there", async () => {
    const { calls, fetchImpl } = fakeFetch(
      json({ Key: "voice-cards/cards/x.wav" }),
      json({ statusCode: "409", error: "Duplicate", code: "KeyAlreadyExists" }, 400),
      json({ statusCode: "403", error: "Unauthorized", code: "InvalidJWT" }, 400),
    );
    expect(await uploadRecording(CREATED.upload, WAV, { fetchImpl })).toEqual({ ok: true, value: null });
    expect(calls[0]).toMatchObject({ url: CREATED.upload.url, method: "PUT", body: WAV });
    expect(calls[0].headers["content-type"]).toBe("audio/wav");
    // No key of any kind goes with the upload.
    expect(calls[0].headers.apikey).toBeUndefined();
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(await uploadRecording(CREATED.upload, WAV, { fetchImpl })).toEqual({ ok: true, value: null });
    expect(await uploadRecording(CREATED.upload, WAV, { fetchImpl })).toMatchObject({
      ok: false,
      code: "upload_failed",
    });
  });

  it("publishes and deletes with the owner's token", async () => {
    const { calls, fetchImpl } = fakeFetch(
      json(CARD),
      cardError("audio_invalid", 422),
      new Response(null, { status: 204 }),
      cardError("not_found", 404),
      cardError("invalid_request", 403),
    );
    expect(await publishCard(ID, TOKEN, { fetchImpl })).toEqual({ ok: true, value: CARD });
    expect(calls[0]).toMatchObject({ url: `/api/cards/${ID}/publish`, method: "POST" });
    expect(calls[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(await publishCard(ID, TOKEN, { fetchImpl })).toMatchObject({ code: "audio_invalid" });
    expect(await deleteCard(ID, TOKEN, { fetchImpl })).toEqual({ ok: true, value: "deleted" });
    expect(calls[2]).toMatchObject({ url: `/api/cards/${ID}`, method: "DELETE" });
    expect(await deleteCard(ID, TOKEN, { fetchImpl })).toEqual({ ok: true, value: "not_found" });
    expect(await deleteCard(ID, TOKEN, { fetchImpl })).toMatchObject({ ok: false, code: "invalid_request" });
  });
});

describe("publishRecording", () => {
  it("makes, uploads and publishes, telling the screen each step", async () => {
    const { calls, fetchImpl } = fakeFetch(json(CREATED, 201), json({}), json(CARD));
    const steps: string[] = [];
    const created: CreateCardResponse[] = [];
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      { fetchImpl, onStep: (step) => steps.push(step), onCreated: (value) => created.push(value) },
    );
    expect(result).toEqual({
      ok: true,
      value: { card: CARD, ownerToken: TOKEN, deletePath: CREATED.delete_path },
    });
    expect(steps).toEqual(["saving", "uploading", "weaving", "done"]);
    expect(created).toEqual([CREATED]);
    expect(calls.map((call) => call.method)).toEqual(["POST", "PUT", "POST"]);
  });

  it("tries again after a dropped connection or a busy server, waiting longer each time", async () => {
    const { waits, sleep } = recorder();
    const { fetchImpl } = fakeFetch(
      new TypeError("offline"),
      cardError("database_failed", 502),
      json(CREATED, 201),
      new TypeError("offline"),
      json({}),
      cardError("storage_failed", 502),
      json(CARD),
    );
    const result = await publishRecording({ request: REQUEST, wav: WAV }, { fetchImpl, sleep });
    expect(result.ok).toBe(true);
    expect(waits).toEqual([RETRY_DELAYS_MS[0], RETRY_DELAYS_MS[1], RETRY_DELAYS_MS[0], RETRY_DELAYS_MS[0]]);
  });

  it("gives up after the last try", async () => {
    const { waits, sleep } = recorder();
    const offline = Array.from({ length: RETRY_DELAYS_MS.length + 1 }, () => new TypeError("offline"));
    const { calls, fetchImpl } = fakeFetch(...offline);
    const result = await publishRecording({ request: REQUEST, wav: WAV }, { fetchImpl, sleep });
    expect(result).toMatchObject({ ok: false, code: "network" });
    expect(calls).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(waits).toEqual(RETRY_DELAYS_MS);
  });

  it("does not try again when the server refused the card", async () => {
    const { waits, sleep } = recorder();
    const { calls, fetchImpl } = fakeFetch(cardError("cards_full", 429));
    const result = await publishRecording({ request: REQUEST, wav: WAV }, { fetchImpl, sleep });
    expect(result).toMatchObject({ ok: false, code: "cards_full" });
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("finishes a card made by an earlier try instead of making a second one", async () => {
    // The file arrived on the earlier try, so storage refuses it as already there.
    const { calls, fetchImpl } = fakeFetch(
      new Response(JSON.stringify({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }), {
        status: 400,
      }),
      json(CARD),
    );
    const steps: string[] = [];
    const created: CreateCardResponse[] = [];
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      {
        fetchImpl,
        resume: { card: CREATED, uploaded: false },
        onStep: (step) => steps.push(step),
        onCreated: (value) => created.push(value),
      },
    );
    expect(result).toEqual({
      ok: true,
      value: { card: CARD, ownerToken: TOKEN, deletePath: CREATED.delete_path },
    });
    expect(calls.map((call) => `${call.method} ${call.url.split("?")[0]}`)).toEqual([
      `PUT ${CREATED.upload.url.split("?")[0]}`,
      `POST /api/cards/${ID}/publish`,
    ]);
    expect(steps).toEqual(["saving", "uploading", "weaving", "done"]);
    expect(created).toEqual([]);
  });

  it("does not send the recording again once it arrived on an earlier try", async () => {
    const { calls, fetchImpl } = fakeFetch(json(CARD));
    const steps: string[] = [];
    let uploads = 0;
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      {
        fetchImpl,
        resume: { card: CREATED, uploaded: true },
        onStep: (step) => steps.push(step),
        onUploaded: () => uploads++,
      },
    );
    expect(result.ok).toBe(true);
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([`POST /api/cards/${ID}/publish`]);
    expect(steps).toEqual(["saving", "uploading", "weaving", "done"]);
    expect(uploads).toBe(0);
  });

  it("still sends the recording when a resumed card's file is missing", async () => {
    const { calls, fetchImpl } = fakeFetch(cardError("audio_missing", 409), json({}), json(CARD));
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      { fetchImpl, resume: { card: CREATED, uploaded: true } },
    );
    expect(result.ok).toBe(true);
    expect(calls.map((call) => call.method)).toEqual(["POST", "PUT", "POST"]);
  });

  it("says when the recording has arrived", async () => {
    const { fetchImpl } = fakeFetch(json(CREATED, 201), json({}), json(CARD));
    const order: string[] = [];
    await publishRecording(
      { request: REQUEST, wav: WAV },
      {
        fetchImpl,
        onStep: (step) => order.push(step),
        onCreated: () => order.push("created"),
        onUploaded: () => order.push("uploaded"),
      },
    );
    expect(order).toEqual(["saving", "created", "uploading", "uploaded", "weaving", "done"]);
  });

  it("sends the recording again when the server did not find it", async () => {
    const { calls, fetchImpl } = fakeFetch(
      json(CREATED, 201),
      json({}),
      cardError("audio_missing", 409),
      json({}),
      json(CARD),
    );
    const result = await publishRecording({ request: REQUEST, wav: WAV }, { fetchImpl });
    expect(result.ok).toBe(true);
    expect(calls.map((call) => call.method)).toEqual(["POST", "PUT", "POST", "PUT", "POST"]);
  });

  it("tries again after an answer that is not the server's own", async () => {
    const { waits, sleep } = recorder();
    const { calls, fetchImpl } = fakeFetch(
      new Response("<html>Bad gateway</html>", { status: 502 }),
      json(CREATED, 201),
      json({}),
      json(CARD),
    );
    const result = await publishRecording({ request: REQUEST, wav: WAV }, { fetchImpl, sleep });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(4);
    expect(waits).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it("never tries again after a refusal, only after a failure that may pass", async () => {
    const refusals: [string, number][] = [
      ["invalid_request", 400],
      ["consent_required", 400],
      ["invalid_whatsapp", 400],
      ["request_too_large", 413],
      ["rate_limited", 429],
      ["cards_full", 429],
      ["cards_unavailable", 503],
      ["not_found", 404],
      ["audio_invalid", 422],
    ];
    for (const [code, status] of refusals) {
      const { waits, sleep } = recorder();
      const { calls, fetchImpl } = fakeFetch(cardError(code, status));
      const result = await createCard(REQUEST, { fetchImpl });
      expect(result, code).toMatchObject({ ok: false, code });
      const whole = await publishRecording(
        { request: REQUEST, wav: WAV },
        { fetchImpl: fakeFetch(cardError(code, status)).fetchImpl, sleep },
      );
      expect(whole, code).toMatchObject({ ok: false, code });
      expect(waits, code).toEqual([]);
      expect(calls, code).toHaveLength(1);
    }
  });

  it("does not wait or send again once the screen has given up", async () => {
    const controller = new AbortController();
    const { waits, sleep } = recorder();
    let attempts = 0;
    const fetchImpl = (async () => {
      attempts += 1;
      // The screen gives up while the request is on its way.
      controller.abort();
      throw new TypeError("offline");
    }) as typeof fetch;
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      { fetchImpl, sleep, signal: controller.signal },
    );
    expect(result).toMatchObject({ ok: false, code: "network" });
    expect(attempts).toBe(1);
    expect(waits).toEqual([]);
  });

  it("sends nothing more when the screen gives up during a wait", async () => {
    const controller = new AbortController();
    const waits: number[] = [];
    let attempts = 0;
    const fetchImpl = (async () => {
      attempts += 1;
      throw new TypeError("offline");
    }) as typeof fetch;
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      {
        fetchImpl,
        signal: controller.signal,
        sleep: async (ms) => {
          waits.push(ms);
          controller.abort();
        },
      },
    );
    expect(result).toMatchObject({ ok: false, code: "network" });
    expect(attempts).toBe(1);
    expect(waits).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it("stops its own wait as soon as the screen gives up", async () => {
    const controller = new AbortController();
    let attempts = 0;
    const fetchImpl = (async () => {
      attempts += 1;
      throw new TypeError("offline");
    }) as typeof fetch;
    setTimeout(() => controller.abort(), 20);
    const started = Date.now();
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      { fetchImpl, signal: controller.signal },
    );
    expect(Date.now() - started).toBeLessThan(RETRY_DELAYS_MS[0] / 2);
    expect(result).toMatchObject({ ok: false, code: "network" });
    expect(attempts).toBe(1);
  });

  it("stops trying once the screen gives up", async () => {
    const controller = new AbortController();
    const { calls, fetchImpl } = fakeFetch(new TypeError("offline"), json(CREATED, 201));
    const result = await publishRecording(
      { request: REQUEST, wav: WAV },
      {
        fetchImpl,
        signal: controller.signal,
        sleep: async () => controller.abort(),
      },
    );
    expect(result).toMatchObject({ ok: false, code: "network" });
    expect(calls).toHaveLength(1);
  });
});

// The client and the real handlers together, with storage and the database
// held in memory: the shapes each side sends must fit the other.
describe("client and card routes together", () => {
  function server() {
    const rows = new Map<string, Record<string, unknown>>();
    const objects = new Map<string, Uint8Array>();
    const store = {
      countSince: async () => 0,
      countAll: async () => rows.size,
      insert: async (row: Record<string, unknown>) => {
        rows.set(String(row.id), { ...row, status: "uploading" });
      },
      uploadUrl: async (path: string) => `https://storage.test/${path}?token=t`,
      findForOwner: async (id: string, hash: string) => {
        const row = rows.get(id);
        return row && row.owner_token_hash === hash ? row : null;
      },
      downloadAudio: async (path: string) => objects.get(path) ?? null,
      publish: async (id: string, hash: string, values: Record<string, unknown>) => {
        const row = rows.get(id);
        if (!row || row.owner_token_hash !== hash || row.status !== "uploading") return null;
        Object.assign(row, values, { status: "published" });
        return row;
      },
      findPublished: async (id: string) => {
        const row = rows.get(id);
        return row?.status === "published" ? row : null;
      },
      publishedAudioPath: async () => null,
      audioLink: async (path: string) => path,
      removeAudio: async (paths: string[]) => paths.forEach((path) => objects.delete(path)),
      deleteRow: async (id: string, hash: string) => {
        const row = rows.get(id);
        if (!row || row.owner_token_hash !== hash) return false;
        rows.delete(id);
        return true;
      },
      staleUploads: async () => [],
      deleteStale: async () => undefined,
    } as unknown as CardStore;
    const handlers = createCardHandlers({
      store,
      translator: null,
      createLimiter: new FixedWindowLimiter(20, 60_000),
      samplesBaseUrl: null,
      now: () => Date.parse("2026-12-14T10:00:00.000Z"),
      newId: () => ID,
      newToken: newOwnerToken,
    });
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const request = new Request(new URL(url, "https://rawi.example"), init);
      if (url.startsWith("https://storage.test/")) {
        const path = new URL(url).pathname.slice(1);
        objects.set(path, new Uint8Array(await request.arrayBuffer()));
        return json({ Key: path });
      }
      const [, , , id, action] = new URL(url, "https://rawi.example").pathname.split("/");
      if (id === undefined) return handlers.create(request);
      if (action === "publish") return handlers.publish(request, id);
      if (request.method === "DELETE") return handlers.remove(request, id);
      return handlers.read(request, id);
    }) as typeof fetch;
    return { fetchImpl, rows, objects };
  }

  it("publishes a card and deletes it with the private token", async () => {
    const { fetchImpl, rows, objects } = server();
    const samples = new Int16Array(32_000).map((_, i) => (i % 40 < 20 ? 6000 : -6000));
    const wav = new Blob([encodeWav(samples, 16000)], { type: "audio/wav" });
    const result = await publishRecording({ request: REQUEST, wav }, { fetchImpl });
    if (!result.ok) throw new Error(result.message);
    expect(result.value.card).toMatchObject({ id: ID, duration: 2, speaker_name: "Umm Saeed" });
    expect(objects.size).toBe(1);
    expect(await deleteCard(ID, result.value.ownerToken, { fetchImpl })).toEqual({
      ok: true,
      value: "deleted",
    });
    expect(rows.size).toBe(0);
    expect(objects.size).toBe(0);
  });
});
