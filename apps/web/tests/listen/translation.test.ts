import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FINISH_IN_FLIGHT,
  FINISH_WAIT_MS,
  MAX_ATTEMPTS,
  OFFLINE_WAIT_MS,
  RATE_LIMIT_WAIT_MS,
  REQUEST_TIMEOUT_MS,
  type SendResult,
  sendToRoute,
  TRANSLATE_BURST,
  TRANSLATE_REFILL_MS,
  TranslationQueue,
} from "../../app/listen/translation";
import {
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  MAX_CONTEXT_CHARS,
  MAX_LINES_PER_REQUEST,
  VISITOR_CHAR_LIMIT,
  VISITOR_LIMIT,
  VISITOR_WINDOW_MS,
} from "@/lib/translate/limits";
import type { TranslateLine } from "@/lib/translate/types";

// A clock the test moves by hand, and a route the test answers by hand, or
// that answers by itself after answerAfterMs, the way OpenAI takes a while.
function harness(options: { burst?: number; refillMs?: number; answerAfterMs?: number } = {}) {
  const { answerAfterMs, ...queueOptions } = options;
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
  const requests: {
    lines: TranslateLine[];
    signal: AbortSignal;
    // The line said before the first line.
    context: string;
    // When the request went out.
    at: number;
    answer: (result: SendResult) => Promise<void>;
  }[] = [];
  const send = (lines: TranslateLine[], signal: AbortSignal, context = "") =>
    new Promise<SendResult>((resolve) => {
      requests.push({
        lines,
        signal,
        context,
        at: now,
        answer: async (result) => {
          resolve(result);
          await Promise.resolve();
          await Promise.resolve();
        },
      });
      if (answerAfterMs !== undefined) clock.setTimeout(() => resolve(english(lines)), answerAfterMs);
    });
  const changes = vi.fn();
  const queue = new TranslationQueue({ send, clock, onChange: changes, ...queueOptions });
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
      await Promise.resolve();
    }
    now = until;
  };
  const english = (lines: TranslateLine[]) => ({
    ok: true as const,
    lines: lines.map((line) => ({ id: line.id, text_en: `English ${line.id}` })),
  });
  return { queue, requests, changes, advance, english, now: () => now };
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

  it("sends the line said before each request's first line, and none at the start", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    expect(h.requests[0].context).toBe("");
    h.queue.add({ id: 1, text: " أنا أمل " });
    h.queue.add({ id: 2, text: "من ليوا" });
    await h.requests[0].answer(h.english(h.requests[0].lines));
    expect(h.requests[1].lines.map((line) => line.id)).toEqual([1, 2]);
    expect(h.requests[1].context).toBe("السلام عليكم");
    await h.requests[1].answer(h.english(h.requests[1].lines));

    // A blank line is skipped; the line before is the last one with words.
    h.queue.addAll([
      { id: 3, text: "  " },
      { id: 4, text: "وين بيتكم" },
    ]);
    expect(h.requests[2].context).toBe("من ليوا");
    // A line tried again keeps the line said before it.
    await h.requests[2].answer({ ok: false, code: "translation_failed" });
    expect(h.requests[3].lines.map((line) => line.id)).toEqual([4]);
    expect(h.requests[3].context).toBe("من ليوا");

    // A new session starts with no line before.
    const next = harness();
    next.queue.add({ id: 0, text: "مرحبا" });
    expect(next.requests[0].context).toBe("");
  });

  it("spends a small budget at once, then one request per refill", async () => {
    const h = harness();
    for (let i = 0; i < TRANSLATE_BURST; i += 1) {
      h.queue.add({ id: i, text: `سطر ${i}` });
      await h.requests[i].answer(h.english(h.requests[i].lines));
    }
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    h.queue.add({ id: 100, text: "سطر بعد الميزانية" });
    h.queue.add({ id: 101, text: "وسطر آخر" });
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    await h.advance(TRANSLATE_REFILL_MS - 1);
    expect(h.requests).toHaveLength(TRANSLATE_BURST);
    await h.advance(1);
    expect(h.requests).toHaveLength(TRANSLATE_BURST + 1);
    expect(h.requests.at(-1)?.lines.map((line) => line.id)).toEqual([100, 101]);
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

  it("lets 5 phones on one Wi-Fi and 10 in total use Listen without reaching the route's limits", () => {
    // The most requests one phone can make in 10 minutes and in an hour.
    const most = TRANSLATE_BURST + Math.floor(VISITOR_WINDOW_MS / TRANSLATE_REFILL_MS);
    const mostInAnHour = TRANSLATE_BURST + Math.floor(GLOBAL_WINDOW_MS / TRANSLATE_REFILL_MS);
    expect(most).toBe(186);
    // A tester's whole /clip session makes about 13 requests (README).
    expect(5 * most + 5 * 13).toBeLessThanOrEqual(VISITOR_LIMIT);
    expect(10 * mostInAnHour).toBeLessThanOrEqual(GLOBAL_LIMIT);
    // A fast talker says about 24 characters a second.
    expect(5 * 24 * (VISITOR_WINDOW_MS / 1000)).toBeLessThanOrEqual(VISITOR_CHAR_LIMIT);
  });

  it("asks for each phrase's English the moment it is final while one person talks normally", async () => {
    // OpenAI takes about a second; phrases end about 3 seconds apart, with a
    // breath after every third. Ten minutes of it.
    const h = harness({ answerAfterMs: 1_000 });
    const gaps = [3_000, 3_000, 3_000, 6_000];
    const added = new Map<number, number>();
    for (let id = 0, elapsed = 0; elapsed < 600_000; id += 1) {
      added.set(id, h.now());
      h.queue.add({ id, text: `جملة رقم ${id}` });
      const gap = gaps[id % gaps.length];
      await h.advance(gap);
      elapsed += gap;
    }
    expect(added.size).toBe(160);
    // Every phrase went out alone, the moment it was added, and has English.
    expect(h.requests).toHaveLength(added.size);
    for (const request of h.requests) {
      expect(request.lines).toHaveLength(1);
      expect(request.at).toBe(added.get(request.lines[0].id));
    }
    for (const id of added.keys()) expect(h.queue.get(id)).toEqual({ status: "done", text: `English ${id}` });
  });

  it("keeps a nonstop fast talker under the route's limit, with no line waiting more than a refill", async () => {
    // A phrase every 2 seconds for 10 minutes empties the budget.
    const h = harness({ answerAfterMs: 0 });
    const added = new Map<number, number>();
    for (let id = 0; id < 300; id += 1) {
      added.set(id, h.now());
      h.queue.add({ id, text: `سطر ${id}` });
      await h.advance(2_000);
    }
    await h.advance(TRANSLATE_REFILL_MS);
    // The most requests in any 10 minutes, wherever the route's window starts.
    const times = h.requests.map((request) => request.at);
    let most = 0;
    for (let first = 0, last = 0; last < times.length; last += 1) {
      while (times[last] - times[first] >= VISITOR_WINDOW_MS) first += 1;
      most = Math.max(most, last - first + 1);
    }
    expect(most).toBeLessThanOrEqual(TRANSLATE_BURST + Math.floor(VISITOR_WINDOW_MS / TRANSLATE_REFILL_MS));
    expect(most).toBeLessThan(VISITOR_LIMIT);
    let longest = 0;
    for (const request of h.requests) {
      for (const line of request.lines) longest = Math.max(longest, request.at - (added.get(line.id) ?? request.at));
    }
    expect(longest).toBeGreaterThan(0);
    expect(longest).toBeLessThanOrEqual(TRANSLATE_REFILL_MS);
    for (const id of added.keys()) expect(h.queue.get(id)?.status).toBe("done");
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

  it("stops asking for the session once the day's budget is used up, and fails every line", async () => {
    const h = harness();
    h.queue.add({ id: 0, text: "السلام عليكم" });
    h.queue.add({ id: 1, text: "أنا من الظفرة" });
    await h.requests[0].answer({ ok: false, code: "daily_limit", retryAfterMs: 3_600_000 });
    expect(h.queue.health).toBe("spent");
    expect(h.queue.get(0)).toEqual({ status: "failed" });
    expect(h.queue.get(1)).toEqual({ status: "failed" });
    h.queue.add({ id: 2, text: "كنا نسكن في ليوا" });
    h.queue.retryNow();
    await h.advance(3_600_000);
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

  it("gives up a request with no answer and tries its lines once more", async () => {
    const { queue, requests, advance, english } = harness();
    queue.add({ id: 0, text: "السلام عليكم" });
    await advance(REQUEST_TIMEOUT_MS - 1);
    expect(requests).toHaveLength(1);
    await advance(1);
    expect(requests[0].signal.aborted).toBe(true);
    expect(requests).toHaveLength(2);
    // A late answer to the request given up changes nothing.
    await requests[0].answer(english(requests[0].lines));
    expect(queue.get(0)).toEqual({ status: "waiting" });
    await advance(REQUEST_TIMEOUT_MS);
    expect(queue.get(0)).toEqual({ status: "failed" });
    expect(requests).toHaveLength(MAX_ATTEMPTS);
  });
});

// Every line on screen when the session stops gets its English, or says it
// has none, within a few seconds.
describe("TranslationQueue after the session stops", () => {
  it("sends the lines still waiting at once, beside a request on its way, whatever the budget", () => {
    const { queue, requests } = harness({ burst: 1 });
    queue.add({ id: 0, text: "السلام عليكم" });
    queue.add({ id: 1, text: "أنا من الظفرة" });
    expect(requests).toHaveLength(1);
    queue.finish();
    expect(requests).toHaveLength(2);
    expect(requests[1].lines.map((line) => line.id)).toEqual([1]);
    expect(requests[0].signal.aborted).toBe(false);
  });

  it(`has at most ${FINISH_IN_FLIGHT} requests on their way at once`, async () => {
    const { queue, requests, english } = harness({ burst: 1 });
    queue.add({ id: 0, text: "سطر" });
    for (let id = 1; id <= 3 * MAX_LINES_PER_REQUEST; id += 1) queue.add({ id, text: "سطر" });
    queue.finish();
    expect(requests).toHaveLength(FINISH_IN_FLIGHT);
    await requests[1].answer(english(requests[1].lines));
    expect(requests).toHaveLength(FINISH_IN_FLIGHT + 1);
    expect(requests.flatMap((request) => request.lines)).toHaveLength(1 + 3 * MAX_LINES_PER_REQUEST);
  });

  it("says a line has no English a few seconds after the stop, and later English replaces it", async () => {
    const { queue, requests, advance, english } = harness();
    queue.add({ id: 0, text: "السلام عليكم" });
    queue.finish();
    await advance(FINISH_WAIT_MS - 1);
    expect(queue.get(0)).toEqual({ status: "waiting" });
    await advance(1);
    expect(queue.get(0)).toEqual({ status: "failed" });
    await requests[0].answer(english(requests[0].lines));
    expect(queue.get(0)).toEqual({ status: "done", text: "English 0" });
  });

  it("counts the wait of a line of the last phrase from when it arrives", async () => {
    const { queue, requests, advance } = harness();
    queue.finish();
    await advance(4_000);
    queue.add({ id: 0, text: "السلام عليكم" });
    expect(requests).toHaveLength(1);
    await advance(FINISH_WAIT_MS - 1);
    expect(queue.get(0)).toEqual({ status: "waiting" });
    await advance(1);
    expect(queue.get(0)).toEqual({ status: "failed" });
  });

  it("still waits as a 429 asks, and says in time that a line has no English yet", async () => {
    const { queue, requests, advance, english } = harness();
    queue.add({ id: 0, text: "السلام عليكم" });
    await requests[0].answer({ ok: false, code: "rate_limited", retryAfterMs: 20_000 });
    queue.finish();
    expect(requests).toHaveLength(1);
    await advance(FINISH_WAIT_MS);
    expect(queue.get(0)).toEqual({ status: "failed" });
    expect(requests).toHaveLength(1);
    await advance(20_000 - FINISH_WAIT_MS);
    expect(requests).toHaveLength(2);
    await requests[1].answer(english(requests[1].lines));
    expect(queue.get(0)).toEqual({ status: "done", text: "English 0" });
  });

  it("fails every waiting line at once when English stops for the day", async () => {
    const { queue, requests } = harness();
    queue.add({ id: 0, text: "السلام عليكم" });
    queue.add({ id: 1, text: "أنا من الظفرة" });
    queue.finish();
    expect(requests).toHaveLength(2);
    await requests[0].answer({ ok: false, code: "daily_limit" });
    expect(requests[1].signal.aborted).toBe(true);
    expect(queue.get(0)).toEqual({ status: "failed" });
    expect(queue.get(1)).toEqual({ status: "failed" });
    expect(queue.health).toBe("spent");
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

  it("posts the end of the line said before as context", async () => {
    const answer = () => new Response(JSON.stringify({ model: "m", lines: [] }), { status: 200 });
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => answer());
    await sendToRoute(lines, new AbortController().signal, "أنا أمل");
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ lines, context: "أنا أمل" });
    const long = "ق".repeat(MAX_CONTEXT_CHARS) + "end";
    await sendToRoute(lines, new AbortController().signal, long);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).context).toBe(long.slice(-MAX_CONTEXT_CHARS));
    await sendToRoute(lines, new AbortController().signal, "");
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toEqual({ lines });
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
