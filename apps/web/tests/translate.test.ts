import { describe, expect, it } from "vitest";
import type { Segment } from "@/lib/asr/contract";
import { TranslationCache } from "@/lib/translate/cache";
import { planBatches } from "@/lib/translate/client";
import { createTranslateHandler, type TranslateDeps } from "@/lib/translate/handler";
import {
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  MAX_BODY_BYTES,
  MAX_CACHED_LINES,
  MAX_CHARS_PER_LINE,
  MAX_CHARS_PER_REQUEST,
  MAX_LINES_PER_REQUEST,
  VISITOR_LIMIT,
  VISITOR_WINDOW_MS,
} from "@/lib/translate/limits";
import { TranslatorError, createOpenAITranslator } from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";

// A stand-in for OpenAI that counts its calls and never costs anything.
function standIn() {
  const calls: string[][] = [];
  const translator = async (lines: string[]) => {
    calls.push(lines);
    return lines.map((line) => `EN(${line})`);
  };
  return { calls, translator };
}

function setup(overrides: Partial<TranslateDeps> = {}) {
  const openai = standIn();
  let now = 1_000_000;
  const deps: TranslateDeps = {
    translator: openai.translator,
    model: "test-model",
    cache: new TranslationCache(100),
    visitorLimiter: new FixedWindowLimiter(VISITOR_LIMIT, VISITOR_WINDOW_MS),
    globalLimiter: new FixedWindowLimiter(GLOBAL_LIMIT, GLOBAL_WINDOW_MS),
    now: () => now,
    ...overrides,
  };
  return {
    handle: createTranslateHandler(deps),
    calls: openai.calls,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

let unique = 0;
function freshLines(count: number) {
  return Array.from({ length: count }, (_, id) => ({ id, text: `line ${(unique += 1)}` }));
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://rawi.example/api/translate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "rawi.example",
      origin: "https://rawi.example",
      "x-forwarded-for": "203.0.113.7",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/translate", () => {
  it("translates lines in order and names the model", async () => {
    const { handle, calls } = setup();
    const response = await handle(
      post({ lines: [{ id: 4, text: "first" }, { id: 9, text: "second" }] }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      model: "test-model",
      lines: [
        { id: 4, text_en: "EN(first)" },
        { id: 9, text_en: "EN(second)" },
      ],
    });
    expect(calls).toEqual([["first", "second"]]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    ["not json", "{"],
    ["no lines", {}],
    ["empty lines", { lines: [] }],
    ["line without text", { lines: [{ id: 0 }] }],
    ["blank text", { lines: [{ id: 0, text: "  " }] }],
    ["id that is not a whole number", { lines: [{ id: 0.5, text: "a" }] }],
    ["repeated id", { lines: [{ id: 1, text: "a" }, { id: 1, text: "b" }] }],
  ])("answers 400 for %s", async (_, body) => {
    const { handle, calls } = setup();
    const response = await handle(post(body));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("invalid_request");
    expect(calls).toHaveLength(0);
  });

  it("answers 413 for too many lines, a line that is too long, or too much text", async () => {
    const { handle, calls } = setup();
    const tooMany = await handle(post({ lines: freshLines(MAX_LINES_PER_REQUEST + 1) }));
    expect(tooMany.status).toBe(413);

    const longLine = await handle(
      post({ lines: [{ id: 0, text: "a".repeat(MAX_CHARS_PER_LINE + 1) }] }),
    );
    expect(longLine.status).toBe(413);

    const perLine = Math.floor(MAX_CHARS_PER_REQUEST / 7) + 1;
    const tooMuch = await handle(
      post({
        lines: Array.from({ length: 7 }, (_, id) => ({
          id,
          text: String(id).repeat(perLine),
        })),
      }),
    );
    expect(tooMuch.status).toBe(413);
    expect((await tooMuch.json()).error.code).toBe("request_too_large");

    const hugeBody = await handle(post("x".repeat(MAX_BODY_BYTES + 1)));
    expect(hugeBody.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("accepts a request exactly at the limits", async () => {
    const { handle } = setup();
    const response = await handle(post({ lines: freshLines(MAX_LINES_PER_REQUEST) }));
    expect(response.status).toBe(200);
    const one = await handle(
      post({ lines: [{ id: 0, text: "b".repeat(MAX_CHARS_PER_LINE) }] }),
    );
    expect(one.status).toBe(200);
  });

  it("refuses a call from a page on another site, and a body that is not JSON", async () => {
    const { handle, calls } = setup();
    const crossSite = await handle(
      post({ lines: freshLines(1) }, { origin: "https://other.example" }),
    );
    expect(crossSite.status).toBe(403);
    const form = await handle(
      post({ lines: freshLines(1) }, { "content-type": "text/plain" }),
    );
    expect(form.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("serves a repeated line from the cache without calling OpenAI again", async () => {
    const { handle, calls } = setup();
    const body = { lines: [{ id: 0, text: "same line" }, { id: 1, text: "other line" }] };
    await handle(post(body));
    const replay = await handle(post(body));
    expect(replay.status).toBe(200);
    expect((await replay.json()).lines[0].text_en).toBe("EN(same line)");
    expect(calls).toHaveLength(1);

    // A request with one new line sends only that line.
    await handle(post({ lines: [{ id: 0, text: "same line" }, { id: 1, text: "new line" }] }));
    expect(calls[1]).toEqual(["new line"]);
  });

  it("serves seeded sample lines for free, even with no key and past every limit", async () => {
    const { handle } = setup({
      translator: null,
      cache: new TranslationCache(100, { "sample line": "Sample line in English" }),
    });
    for (let i = 0; i < VISITOR_LIMIT + 5; i += 1) {
      const response = await handle(post({ lines: [{ id: 0, text: " sample  line " }] }));
      expect(response.status).toBe(200);
      expect((await response.json()).lines[0].text_en).toBe("Sample line in English");
    }
  });

  it("answers 503 for a new line when no OpenAI key is set", async () => {
    const { handle } = setup({ translator: null });
    const response = await handle(post({ lines: freshLines(1) }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("translation_unavailable");
  });

  it("limits one visitor, leaves other visitors alone, and opens again after the window", async () => {
    const { handle, calls, advance } = setup();
    for (let i = 0; i < VISITOR_LIMIT; i += 1) {
      expect((await handle(post({ lines: freshLines(1) }))).status).toBe(200);
    }
    const refused = await handle(post({ lines: freshLines(1) }));
    expect(refused.status).toBe(429);
    expect((await refused.json()).error.code).toBe("rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(calls).toHaveLength(VISITOR_LIMIT);

    const other = await handle(
      post({ lines: freshLines(1) }, { "x-forwarded-for": "198.51.100.9" }),
    );
    expect(other.status).toBe(200);

    advance(VISITOR_WINDOW_MS);
    expect((await handle(post({ lines: freshLines(1) }))).status).toBe(200);
  });

  it("limits all visitors together per hour", async () => {
    const { handle, calls, advance } = setup();
    for (let i = 0; i < GLOBAL_LIMIT; i += 1) {
      const response = await handle(
        post({ lines: freshLines(1) }, { "x-forwarded-for": `10.0.${i % 250}.${i % 200}` }),
      );
      expect(response.status).toBe(200);
    }
    const refused = await handle(
      post({ lines: freshLines(1) }, { "x-forwarded-for": "192.0.2.1" }),
    );
    expect(refused.status).toBe(429);
    expect(calls).toHaveLength(GLOBAL_LIMIT);

    advance(GLOBAL_WINDOW_MS);
    const later = await handle(
      post({ lines: freshLines(1) }, { "x-forwarded-for": "192.0.2.1" }),
    );
    expect(later.status).toBe(200);
  });

  it("answers 502 when OpenAI fails, counts the attempt and caches nothing", async () => {
    let attempts = 0;
    const { handle } = setup({
      translator: async () => {
        attempts += 1;
        throw new TranslatorError("down");
      },
    });
    const body = { lines: [{ id: 0, text: "will fail" }] };
    const response = await handle(post(body));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("translation_failed");
    await handle(post(body));
    expect(attempts).toBe(2);
  });

  it("fits a normal tester session well inside the limits", async () => {
    // One tester: 3 sample clips played twice each and 2 uploads of the
    // longest clip the service accepts, at one caption every 3 seconds.
    const { handle, calls } = setup({ cache: new TranslationCache(MAX_CACHED_LINES) });
    const segmentsOf = (clip: string, count: number): Segment[] =>
      Array.from({ length: count }, (_, id) => ({
        id,
        start: id * 3,
        end: id * 3 + 2.5,
        text: `${clip} caption ${id} ${"word ".repeat(12)}`,
      }));
    const clips = [
      segmentsOf("sample-1", 12),
      segmentsOf("sample-2", 12),
      segmentsOf("sample-3", 12),
      segmentsOf("upload-1", 100),
      segmentsOf("upload-2", 100),
    ];
    const session = [...clips, clips[0], clips[1], clips[2]];
    let requests = 0;
    for (const segments of session) {
      const { batches, skipped } = planBatches(segments);
      expect(skipped).toEqual([]);
      for (const batch of batches) {
        requests += 1;
        const response = await handle(post({ lines: batch }));
        expect(response.status).toBe(200);
      }
    }
    expect(requests).toBeLessThanOrEqual(20);
    // Replays came from the cache, so OpenAI saw each clip once.
    expect(calls.length).toBeLessThanOrEqual(VISITOR_LIMIT / 2);
    expect(calls.length).toBeLessThan(requests);
  });
});

describe("planBatches", () => {
  const segment = (id: number, text: string): Segment => ({ id, start: id, end: id + 0.5, text });

  it("keeps every batch inside the request limits", () => {
    const segments = Array.from({ length: 95 }, (_, id) => segment(id, "x".repeat(400)));
    const { batches, skipped } = planBatches(segments);
    expect(skipped).toEqual([]);
    expect(batches.flat().map((line) => line.id)).toEqual(segments.map((s) => s.id));
    for (const batch of batches) {
      expect(batch.length).toBeLessThanOrEqual(MAX_LINES_PER_REQUEST);
      const chars = batch.reduce((sum, line) => sum + line.text.length, 0);
      expect(chars).toBeLessThanOrEqual(MAX_CHARS_PER_REQUEST);
    }
  });

  it("leaves out a line that is too long for the route", () => {
    const { batches, skipped } = planBatches([
      segment(0, "ok"),
      segment(1, "y".repeat(MAX_CHARS_PER_LINE + 1)),
    ]);
    expect(skipped).toEqual([1]);
    expect(batches).toEqual([[{ id: 0, text: "ok" }]]);
  });
});

describe("OpenAI translator", () => {
  const reply = (translations: unknown) =>
    Response.json({
      status: "completed",
      output: [
        { type: "reasoning", summary: [] },
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: JSON.stringify({ translations }) }],
        },
      ],
    });

  it("sends only text to the Responses API and reads the lines back", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const translate = createOpenAITranslator({
      apiKey: "test-key",
      model: "gpt-6-luna",
      baseUrl: "https://openai.example/v1/",
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen = { url, init };
        return reply([" one ", "two"]);
      }) as unknown as typeof fetch,
    });
    expect(await translate(["a", "b"])).toEqual(["one", "two"]);

    const { url, init } = seen as unknown as { url: string; init: RequestInit };
    expect(url).toBe("https://openai.example/v1/responses");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("gpt-6-luna");
    expect(JSON.parse(body.input)).toEqual(["a", "b"]);
    expect(body.store).toBe(false);
    expect(body.text.format.type).toBe("json_schema");
    expect(body.max_output_tokens).toBeGreaterThan(0);
  });

  it.each([
    ["the wrong number of lines", () => reply(["only one"])],
    ["a line that is not text", () => reply(["one", 2])],
    ["an error status", () => Response.json({ error: { message: "secret detail" } }, { status: 401 })],
    ["no text", () => Response.json({ output: [] })],
    ["text that is not JSON", () =>
      Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: "hi" }] }] })],
  ])("fails on %s", async (_, respond) => {
    const translate = createOpenAITranslator({
      apiKey: "test-key",
      model: "m",
      fetchImpl: (async () => respond()) as unknown as typeof fetch,
    });
    const error = await translate(["a", "b"]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TranslatorError);
    expect((error as Error).message).not.toContain("secret detail");
  });
});
