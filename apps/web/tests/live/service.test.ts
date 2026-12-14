import { describe, expect, it } from "vitest";
import { httpTransport } from "@/lib/live/service";

type Call = { url: string; init: RequestInit };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// A fetch that records its calls and answers with `answer`.
function fakeFetch(answer: (call: Call) => Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = ((url: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

// A fetch that never answers, and fails the way a browser does once its
// signal aborts.
function silentFetch() {
  return fakeFetch(
    ({ init }) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("The operation was aborted.", "AbortError")),
        );
      }),
  );
}

const HEALTH = { status: "ok", model_id: "rawi-model", model_revision: "abc", streaming: false };
const never = () => new AbortController().signal;

describe("httpTransport health", () => {
  it("asks GET /health without the cache and reads the model", async () => {
    const { calls, fetchImpl } = fakeFetch(async () => json(200, HEALTH));
    const outcome = await httpTransport("https://speech.example/", 5_000, fetchImpl).health(
      never(),
    );
    expect(outcome).toEqual({ ok: true, health: HEALTH });
    expect(calls.map((call) => call.url)).toEqual(["https://speech.example/health"]);
    expect(calls[0].init.cache).toBe("no-store");
  });

  it("reads 503 as a model that cannot load", async () => {
    const { fetchImpl } = fakeFetch(async () =>
      json(503, { error: { code: "model_unavailable", message: "x" } }),
    );
    expect(await httpTransport("https://s", 5_000, fetchImpl).health(never())).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("keeps a call that ran out of time apart from a lost connection", async () => {
    const { fetchImpl } = silentFetch();
    // Still waking: the engine asks again at once and the page says waking.
    expect(await httpTransport("https://s", 30, fetchImpl).health(never())).toEqual({
      ok: false,
      reason: "timeout",
    });
    const offline = fakeFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await httpTransport("https://s", 5_000, offline.fetchImpl).health(never())).toEqual({
      ok: false,
      reason: "network",
    });
  });

  it("calls an answer it cannot use a bad response", async () => {
    const answers = [
      json(200, { status: "ok" }),
      json(200, { model_id: 7 }),
      new Response("<html>gateway</html>", { status: 200 }),
      json(500, { error: { code: "internal_error", message: "x" } }),
    ];
    for (const answer of answers) {
      const { fetchImpl } = fakeFetch(async () => answer);
      expect(await httpTransport("https://s", 5_000, fetchImpl).health(never())).toEqual({
        ok: false,
        reason: "bad_response",
      });
    }
  });

  it("throws when the caller stops it, so the engine knows nobody waits", async () => {
    const { fetchImpl } = silentFetch();
    const controller = new AbortController();
    const asked = httpTransport("https://s", 5_000, fetchImpl).health(controller.signal);
    controller.abort();
    await expect(asked).rejects.toThrow();
  });
});

describe("httpTransport transcribe", () => {
  const audio = new Blob([new Uint8Array(44)], { type: "audio/wav" });

  it("sends the piece as the audio field and reads its lines", async () => {
    const { calls, fetchImpl } = fakeFetch(async () =>
      json(200, {
        model_id: "rawi-model",
        language: "ar",
        duration: 2.1,
        segments: [{ id: 0, start: 0.2, end: 1.9, text: "هلا والله" }],
      }),
    );
    const outcome = await httpTransport("https://s/", 5_000, fetchImpl).transcribe(
      audio,
      "piece-3.wav",
      never(),
    );
    expect(outcome).toEqual({
      ok: true,
      modelId: "rawi-model",
      segments: [{ id: 0, start: 0.2, end: 1.9, text: "هلا والله" }],
    });
    expect(calls[0].url).toBe("https://s/transcribe");
    expect(calls[0].init.method).toBe("POST");
    const sent = (calls[0].init.body as FormData).get("audio") as File;
    expect(sent.name).toBe("piece-3.wav");
    expect(sent.type).toBe("audio/wav");
  });

  it("passes the service's error code on, and names a lost connection and a timeout", async () => {
    const refused = fakeFetch(async () =>
      json(422, { error: { code: "unsupported_audio", message: "x" } }),
    );
    expect(
      await httpTransport("https://s", 5_000, refused.fetchImpl).transcribe(audio, "a.wav", never()),
    ).toEqual({ ok: false, code: "unsupported_audio" });
    const offline = fakeFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(
      await httpTransport("https://s", 5_000, offline.fetchImpl).transcribe(audio, "a.wav", never()),
    ).toEqual({ ok: false, code: "network" });
    const slow = silentFetch();
    expect(
      await httpTransport("https://s", 30, slow.fetchImpl).transcribe(audio, "a.wav", never()),
    ).toEqual({ ok: false, code: "timeout" });
  });

  it("throws when the caller stops it", async () => {
    const { fetchImpl } = silentFetch();
    const controller = new AbortController();
    const asked = httpTransport("https://s", 5_000, fetchImpl).transcribe(
      audio,
      "a.wav",
      controller.signal,
    );
    controller.abort();
    await expect(asked).rejects.toThrow();
  });
});
