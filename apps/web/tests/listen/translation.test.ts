import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_ATTEMPTS,
  OFFLINE_WAIT_MS,
  RATE_LIMIT_WAIT_MS,
  type SendResult,
  sendToRoute,
  TRANSLATE_BURST,
  TRANSLATE_REFILL_MS,
  TranslationQueue,
} from "../../app/listen/translation";
import type { TranslateLine } from "@/lib/translate/types";

// A clock the test moves by hand, and a route the test answers by hand.
function harness(options: { burst?: number; refillMs?: number } = {}) {
  let now = 1_000_000;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const clock = {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimeout: (handle: unknown) => {
      timers = timers.filter((timer) => timer.id !== handle);
    },
  };
  const requests: { lines: TranslateLine[]; signal: AbortSignal; answer: (result: SendResult) => Promise<void> }[] =
    [];
  const send = (lines: TranslateLine[], signal: AbortSignal) =>
    new Promise<SendResult>((resolve) => {
      requests.push({
        lines,
        signal,
        answer: async (result) => {
          resolve(result);
          await Promise.resolve();
          await Promise.resolve();
        },
      });
    });
  const changes = vi.fn();
  const queue = new TranslationQueue({ send, clock, onChange: changes, ...options });
  const advance = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (due === undefined || due.at > until) break;
      timers = timers.slice(1);
      now = due.at;
      due.fn();
      await Promise.resolve();
    }
    now = until;
  };
  const english = (lines: TranslateLine[]) => ({
    ok: true as const,
    lines: lines.map((line) => ({ id: line.id, text_en: `English ${line.id}` })),
  });
  return { queue, requests, changes, advance, english };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TranslationQueue", () => {
  it("sends one request at a time and gathers lines that wait into the next", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    h.queue.add({ id: 1, text: "أنا من الظفرة" });
    h.queue.add({ id: 2, text: "كنا نسكن في ليوا" });
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0].lines.map((line) => line.id)).toEqual([0]);
    expect(h.queue.get(1)).toEqual({ status: "waiting" });

    await h.requests[0].answer(h.english(h.requests[0].lines));
    expect(h.queue.get(0)).toEqual({ status: "done", text: "English 0" });
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].lines.map((line) => line.id)).toEqual([1, 2]);
    await h.requests[1].answer(h.english(h.requests[1].lines));
    expect(h.queue.get(2)).toEqual({ status: "done", text: "English 2" });
    expect(h.queue.health).toBe("working");
    expect(h.changes).toHaveBeenCalled();
  });

  it("spends a small budget at once, then one request per refill", async () => {
    const h = harness();
    for (let i = 0; i < TRANSLATE_BURST; i += 1) {
      h.queue.add({ id: i, text: `سطر ${i}` });
      await h.requests[i].answer(h.english(h.requests[i].lines));
    }
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    h.queue.add({ id: 10, text: "سطر بعد الميزانية" });
    h.queue.add({ id: 11, text: "وسطر آخر" });
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    await h.advance(TRANSLATE_REFILL_MS - 1);
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    await h.advance(1);
    expect(h.requests).toHaveLength(TRANSLATE_BURST + 1);
    expect(h.requests.at(-1)?.lines.map((line) => line.id)).toEqual([10, 11]);
  });

  it("sends lines that arrive together in one request, for one share of the budget", async () => {
    const h = harness({ burst: 2 });
    h.queue.addAll([
      { id: 0, text: "السلام عليكم" },
      { id: 1, text: "أنا من الظفرة" },
    ]);
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0].lines.map((line) => line.id)).toEqual([0, 1]);
    expect(h.changes).toHaveBeenCalledTimes(1);
    await h.requests[0].answer(h.english(h.requests[0].lines));
    expect(h.queue.get(1)).toEqual({ status: "done", text: "English 1" });

    // A line already asked for and an empty line are left out of the next.
    h.queue.addAll([
      { id: 1, text: "أنا من الظفرة" },
      { id: 2, text: "كنا نسكن في ليوا" },
      { id: 3, text: "  " },
      { id: 4, text: "بين النخيل" },
    ]);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].lines.map((line) => line.id)).toEqual([2, 4]);
    expect(h.queue.get(3)).toEqual({ status: "failed" });
    await h.requests[1].answer(h.english(h.requests[1].lines));

    // Two pieces spent the budget of two requests, so the next waits.
    h.queue.addAll([{ id: 5, text: "في الصيف نجني الرطب" }]);
    expect(h.requests).toHaveLength(2);
    expect(h.queue.get(5)).toEqual({ status: "waiting" });

    // Lines it has all seen already change nothing.
    const before = h.changes.mock.calls.length;
    h.queue.addAll([{ id: 0, text: "السلام عليكم" }]);
    h.queue.addAll([]);
    expect(h.changes).toHaveBeenCalledTimes(before);
  });

  it("stays under the route's 30 requests in 10 minutes", async () => {
    const h = harness();
    for (let second = 0; second < 600; second += 2) {
      h.queue.add({ id: second, text: `سطر ${second}` });
      const open = h.requests.at(-1);
      if (open !== undefined && !open.signal.aborted) await open.answer(h.english(open.lines));
      await h.advance(2_000);
    }
    expect(h.requests.length).toBeLessThanOrEqual(28);
    expect(h.requests.length).toBeGreaterThanOrEqual(20);
  });

  it("never sends more than the route takes in one request", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "أول" });
    for (let i = 1; i <= 30; i += 1) h.queue.add({ id: i, text: "ب".repeat(500) });
    await h.requests[0].answer(h.english(h.requests[0].lines));
    const second = h.requests[1].lines;
    expect(second.length).toBeLessThanOrEqual(20);
    expect(second.reduce((sum, line) => sum + line.text.length, 0)).toBeLessThanOrEqual(6000);
  });

  it("waits as long as a 429 asks, then goes on", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "rate_limited", retryAfterMs: 90_000 });
    expect(h.queue.health).toBe("limited");
    expect(h.queue.get(0)).toEqual({ status: "waiting" });
    await h.advance(89_999);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests).toHaveLength(2);
    await h.requests[1].answer(h.english(h.requests[1].lines));
    expect(h.queue.health).toBe("working");
    expect(h.queue.get(0)).toEqual({ status: "done", text: "English 0" });
  });

  it("after a 429 sends one request when the wait ends, in line order, and the next a refill later", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "rate_limited", retryAfterMs: 60_000 });
    // A line that arrives during the wait goes after the refused one.
    h.queue.add({ id: 1, text: "أنا من الظفرة" });
    await h.advance(59_999);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].lines.map((line) => line.id)).toEqual([0, 1]);
    await h.requests[1].answer(h.english(h.requests[1].lines));

    // That request spent the whole budget: the next waits a full refill.
    h.queue.add({ id: 2, text: "كنا نسكن في ليوا" });
    expect(h.requests).toHaveLength(2);
    await h.advance(TRANSLATE_REFILL_MS - 1);
    expect(h.requests).toHaveLength(2);
    await h.advance(1);
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].lines.map((line) => line.id)).toEqual([2]);
  });

  it("after a 429 with a short wait still sends at the end of that wait", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "rate_limited", retryAfterMs: 5_000 });
    await h.advance(4_999);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests).toHaveLength(2);
  });

  it("waits a minute after a 429 that names no wait", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "rate_limited" });
    await h.advance(RATE_LIMIT_WAIT_MS - 1);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests).toHaveLength(2);
  });

  it("stops asking when the server has no translation, and fails every line", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    h.queue.add({ id: 1, text: "أنا من الظفرة" });
    await h.requests[0].answer({ ok: false, code: "translation_unavailable" });
    expect(h.queue.health).toBe("unavailable");
    expect(h.queue.get(0)).toEqual({ status: "failed" });
    expect(h.queue.get(1)).toEqual({ status: "failed" });
    h.queue.add({ id: 2, text: "كنا نسكن في ليوا" });
    h.queue.retryNow();
    expect(h.queue.get(2)).toEqual({ status: "failed" });
    expect(h.requests).toHaveLength(1);
  });

  it("backs off while offline, and asks again at once when told", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "network" });
    expect(h.queue.health).toBe("offline");
    await h.advance(OFFLINE_WAIT_MS[0]);
    expect(h.requests).toHaveLength(2);
    await h.requests[1].answer({ ok: false, code: "network" });
    await h.advance(OFFLINE_WAIT_MS[1] - 1);
    expect(h.requests).toHaveLength(2);
    h.queue.retryNow();
    expect(h.requests).toHaveLength(3);
    await h.requests[2].answer(h.english(h.requests[2].lines));
    expect(h.queue.health).toBe("working");
  });

  it("does not spend the budget on requests that never reached the route", async () => {
    const h = harness({ burst: 1, refillMs: 60_000 });
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: false, code: "network" });
    await h.advance(OFFLINE_WAIT_MS[0]);
    expect(h.requests).toHaveLength(2);
  });

  it("tries a failed line once more, then gives it up", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      await h.requests[attempt].answer({ ok: false, code: "translation_failed" });
    }
    expect(h.requests).toHaveLength(MAX_ATTEMPTS);
    expect(h.queue.get(0)).toEqual({ status: "failed" });
  });

  it("fails empty, too long and unanswered lines without a request", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "   " });
    h.queue.add({ id: 1, text: "ا".repeat(1001) });
    expect(h.queue.get(0)).toEqual({ status: "failed" });
    expect(h.queue.get(1)).toEqual({ status: "failed" });
    expect(h.requests).toHaveLength(0);
    h.queue.add({ id: 2, text: "السلام عليكم" });
    await h.requests[0].answer({ ok: true, lines: [] });
    expect(h.queue.get(2)).toEqual({ status: "failed" });
  });

  it("translates a line once", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    await h.requests[0].answer(h.english(h.requests[0].lines));
    h.queue.add({ id: 0, text: "السلام عليكم" });
    expect(h.requests).toHaveLength(1);
  });

  it("drops answers that come after it is disposed", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    h.queue.dispose();
    expect(h.requests[0].signal.aborted).toBe(true);
    await h.requests[0].answer(h.english(h.requests[0].lines));
    expect(h.queue.get(0)).toEqual({ status: "waiting" });
    h.queue.add({ id: 1, text: "أنا من الظفرة" });
    expect(h.requests).toHaveLength(1);
  });

  it("reads no clock when it is made", () => {
    const now = vi.fn(() => 0);
    new TranslationQueue({ send: vi.fn(), clock: { now, setTimeout: vi.fn(), clearTimeout: vi.fn() } });
    expect(now).not.toHaveBeenCalled();
  });
});

describe("sendToRoute", () => {
  const lines = [{ id: 4, text: "السلام عليكم" }];

  it("posts the lines and reads the English", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ model: "m", lines: [{ id: 4, text_en: "Peace be upon you" }, { id: "x" }] }), {
        status: 200,
      }),
    );
    const result = await sendToRoute(lines, new AbortController().signal);
    expect(result).toEqual({ ok: true, lines: [{ id: 4, text_en: "Peace be upon you" }] });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/translate");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ lines });
  });

  it("reads the error code and the wait a 429 asks for", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "rate_limited", message: "Too many" } }), {
        status: 429,
        headers: { "Retry-After": "42" },
      }),
    );
    expect(await sendToRoute(lines, new AbortController().signal)).toEqual({
      ok: false,
      code: "rate_limited",
      retryAfterMs: 42_000,
    });
  });

  it("calls a lost connection a network error and an unreadable answer a failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await sendToRoute(lines, new AbortController().signal)).toEqual({ ok: false, code: "network" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    expect(await sendToRoute(lines, new AbortController().signal)).toMatchObject({
      ok: false,
      code: "translation_failed",
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ nope: 1 }), { status: 200 }));
    expect(await sendToRoute(lines, new AbortController().signal)).toEqual({ ok: false, code: "translation_failed" });
  });
});
