import { describe, expect, it } from "vitest";
import type { Segment } from "@/lib/asr/contract";
import { costMicroUsd, PROMPT_TOKENS, usdToMicroUsd } from "@/lib/majlis/cost";
import { TranslationCache } from "@/lib/translate/cache";
import { planBatches } from "@/lib/translate/client";
import {
  addressHash,
  type Booking,
  type DayBudget,
  DayBudgetError,
  databaseDayBudget,
  memoryDayBudget,
  secondsToNextUaeDay,
  shareAddress,
  uaeDay,
} from "@/lib/translate/dayBudget";
import { createTranslateHandler, failedCallCost, type TranslateDeps } from "@/lib/translate/handler";
import {
  ADDRESS_DAY_SHARE,
  DEFAULT_DAY_CAP_USD,
  DEFAULT_TRANSLATE_MODEL,
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  MAX_BODY_BYTES,
  MAX_CACHED_LINES,
  MAX_CHARS_PER_LINE,
  MAX_CHARS_PER_REQUEST,
  MAX_CONTEXT_CHARS,
  MAX_LINES_PER_REQUEST,
  MAX_OUTPUT_TOKENS,
  OUTPUT_TOKENS_BASE,
  OUTPUT_TOKENS_PER_CHAR,
  OUTPUT_TOKENS_PER_LINE,
  VISITOR_CHAR_LIMIT,
  VISITOR_LIMIT,
  VISITOR_WINDOW_MS,
} from "@/lib/translate/limits";
import {
  TranslatorError,
  costOf,
  createOpenAIMeteredTranslator,
  createOpenAITranslator,
  inputFor,
  outputTokensFor,
  reserveFor,
  type TokenUsage,
} from "@/lib/translate/openai";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { dayCapFromEnv } from "@/lib/translate/server";

// What the stand-in says each call used.
const USAGE: TokenUsage = { inputTokens: 120, outputTokens: 30 };

// A stand-in for OpenAI that counts its calls and never costs anything,
// and keeps the line said before each call's lines.
function standIn() {
  const calls: string[][] = [];
  const befores: string[] = [];
  const translator = async (lines: string[], before = "") => {
    calls.push(lines);
    befores.push(before);
    return { lines: lines.map((line) => `EN(${line})`), usage: USAGE };
  };
  return { calls, befores, translator };
}

// 12:00 on 15 December 2026 in the UAE (08:00 UTC).
const NOON_UAE = Date.UTC(2026, 11, 15, 8);

// The live caps: 1 US dollar a day, 40 percent of it for one address.
const DAY_CAP = usdToMicroUsd(DEFAULT_DAY_CAP_USD);
const ADDRESS_CAP = Math.floor(DAY_CAP * ADDRESS_DAY_SHARE);

function setup(overrides: Partial<TranslateDeps> = {}) {
  const openai = standIn();
  let now = NOON_UAE;
  const deps: TranslateDeps = {
    translator: openai.translator,
    model: "test-model",
    cache: new TranslationCache(100),
    visitorLimiter: new FixedWindowLimiter(VISITOR_LIMIT, VISITOR_WINDOW_MS),
    visitorCharLimiter: new FixedWindowLimiter(VISITOR_CHAR_LIMIT, VISITOR_WINDOW_MS),
    globalLimiter: new FixedWindowLimiter(GLOBAL_LIMIT, GLOBAL_WINDOW_MS),
    // The stand-in model is priced as an unknown model, 20 times the live
    // one, so one address may spend the whole day here. The address's share
    // has tests of its own, at the live price.
    dayBudget: memoryDayBudget(DAY_CAP, DAY_CAP, () => now),
    now: () => now,
    ...overrides,
  };
  return {
    handle: createTranslateHandler(deps),
    calls: openai.calls,
    befores: openai.befores,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
  };
}

// A day budget that records what the route asks of it.
function recordingBudget(answer: (amount: number) => Promise<Booking>) {
  const reserves: { amount: number; address: string }[] = [];
  const settles: { day: string; address: string; reserved: number; actual: number }[] = [];
  const budget: DayBudget = {
    reserve: async (amount, address) => {
      reserves.push({ amount, address });
      return answer(amount);
    },
    settle: async (day, address, reserved, actual) => {
      settles.push({ day, address, reserved, actual });
    },
  };
  return { budget, reserves, settles };
}

let unique = 0;
function freshLines(count: number) {
  return Array.from({ length: count }, (_, id) => ({ id, text: `line ${(unique += 1)}` }));
}

// A request filled to the size limit with new lines.
function fullLines() {
  const length = MAX_CHARS_PER_REQUEST / MAX_LINES_PER_REQUEST;
  return Array.from({ length: MAX_LINES_PER_REQUEST }, (_, id) => {
    const mark = String((unique += 1));
    return { id, text: mark + "ب".repeat(length - mark.length) };
  });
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

  it("sends OpenAI the line said before the new lines, and keys the cache by the line alone", async () => {
    const { handle, calls, befores } = setup();
    // The page sends the line before as context.
    const named = await handle(post({ lines: [{ id: 7, text: "أنا أمل" }], context: "  مرحبا  " }));
    expect(named.status).toBe(200);
    expect(calls).toEqual([["أنا أمل"]]);
    expect(befores).toEqual(["مرحبا"]);

    // No context and no line before: nothing goes with the lines.
    await handle(post({ lines: [{ id: 0, text: "first" }, { id: 1, text: "second" }] }));
    expect(befores[1]).toBe("");

    // A line served from memory is still the line before the next new one.
    await handle(post({ lines: [{ id: 0, text: "first" }, { id: 1, text: "third" }], context: "older" }));
    expect(calls[2]).toEqual(["third"]);
    expect(befores[2]).toBe("first");

    // A stored line is found whatever was said before it, for free.
    const again = await handle(post({ lines: [{ id: 3, text: "أنا أمل" }], context: "something else" }));
    expect((await again.json()).lines).toEqual([{ id: 3, text_en: "EN(أنا أمل)" }]);
    expect(calls).toHaveLength(3);
  });

  it("sends the end of a long line before, and refuses context too long or not text", async () => {
    const { handle, calls, befores } = setup();
    const long = "ق".repeat(MAX_CHARS_PER_LINE - 1) + "ك";
    await handle(post({ lines: [{ id: 0, text: long }, { id: 1, text: "after a long line" }] }));
    // The long line itself is new, so it is the first line sent.
    expect(befores[0]).toBe("");
    await handle(post({ lines: [{ id: 0, text: long }, { id: 1, text: "after it again" }] }));
    expect(befores[1]).toBe(long.slice(-MAX_CONTEXT_CHARS));

    const atLimit = await handle(post({ lines: freshLines(1), context: "x".repeat(MAX_CONTEXT_CHARS) }));
    expect(atLimit.status).toBe(200);
    const tooLong = await handle(post({ lines: freshLines(1), context: "x".repeat(MAX_CONTEXT_CHARS + 1) }));
    expect(tooLong.status).toBe(413);
    expect((await tooLong.json()).error.code).toBe("request_too_large");
    const notText = await handle(post({ lines: freshLines(1), context: 5 }));
    expect(notText.status).toBe(400);
    expect((await notText.json()).error.code).toBe("invalid_request");
    expect(calls).toHaveLength(3);
  });

  it("counts the line before in the reservation and in the visitor's characters", async () => {
    const recorded = recordingBudget(async () => ({ ok: true, day: "2026-12-15" }));
    const { handle } = setup({
      dayBudget: recorded.budget,
      visitorCharLimiter: new FixedWindowLimiter(20, VISITOR_WINDOW_MS),
    });
    expect((await handle(post({ lines: [{ id: 0, text: "abcde" }], context: "قبلها" }))).status).toBe(200);
    expect(recorded.reserves[0].amount).toBe(reserveFor("test-model", ["abcde"], "قبلها"));
    expect(recorded.reserves[0].amount).toBeGreaterThan(reserveFor("test-model", ["abcde"]));

    // 10 characters counted so far: 5 of the line and 5 of the line before.
    const over = await handle(post({ lines: [{ id: 0, text: "fghij" }], context: "123456" }));
    expect(over.status).toBe(429);
    expect((await over.json()).error.code).toBe("rate_limited");
    expect((await handle(post({ lines: [{ id: 0, text: "fghij" }], context: "12345" }))).status).toBe(200);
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

  it("limits the Arabic one visitor sends to OpenAI in 10 minutes, and opens again after the window", async () => {
    const { handle, calls, advance } = setup();
    const fullOnes = Math.ceil(VISITOR_CHAR_LIMIT / MAX_CHARS_PER_REQUEST) - 1;
    for (let i = 0; i < fullOnes; i += 1) {
      expect((await handle(post({ lines: fullLines() }))).status).toBe(200);
    }
    // What is left fits exactly, in lines of up to 300 characters.
    let left = VISITOR_CHAR_LIMIT - fullOnes * MAX_CHARS_PER_REQUEST;
    const rest: { id: number; text: string }[] = [];
    while (left > 0) {
      const size = Math.min(300, left);
      const mark = String((unique += 1));
      rest.push({ id: rest.length, text: mark + "ب".repeat(size - mark.length) });
      left -= size;
    }
    expect((await handle(post({ lines: rest }))).status).toBe(200);
    // One more line does not.
    const refused = await handle(post({ lines: freshLines(1) }));
    expect(refused.status).toBe(429);
    expect((await refused.json()).error.code).toBe("rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(calls).toHaveLength(fullOnes + 1);

    // Other visitors are untouched.
    const other = await handle(post({ lines: fullLines() }, { "x-forwarded-for": "198.51.100.9" }));
    expect(other.status).toBe(200);

    advance(VISITOR_WINDOW_MS);
    expect((await handle(post({ lines: fullLines() }))).status).toBe(200);
  });

  it("counts only the Arabic that reaches OpenAI", async () => {
    const { handle, calls } = setup();
    const lines = fullLines();
    const rounds = Math.ceil(VISITOR_CHAR_LIMIT / MAX_CHARS_PER_REQUEST) + 2;
    for (let i = 0; i < rounds; i += 1) {
      expect((await handle(post({ lines }))).status).toBe(200);
    }
    expect(calls).toHaveLength(1);
  });

  it("fits 5 phones of nonstop Listen on one Wi-Fi for 10 minutes next to Clip sessions", async () => {
    // At the live model's price, so the address's share of the day is
    // counted as it would be live.
    const { handle } = setup({
      cache: new TranslationCache(MAX_CACHED_LINES),
      model: DEFAULT_TRANSLATE_MODEL,
      dayBudget: memoryDayBudget(DAY_CAP, ADDRESS_CAP, () => NOON_UAE),
    });
    // Each phone spends Listen's whole budget for 10 minutes, 186 requests,
    // with lines of a fast talker: 24 characters a second for 600 seconds
    // is 77 characters a line.
    for (let i = 0; i < 5 * 186; i += 1) {
      const mark = String((unique += 1));
      const response = await handle(post({ lines: [{ id: i, text: mark + "ق".repeat(77 - mark.length) }] }));
      expect(response.status).toBe(200);
    }
    // Two uploads of the longest clip, a caption every 3 seconds.
    for (const clip of ["upload-1", "upload-2"]) {
      const segments: Segment[] = Array.from({ length: 100 }, (_, id) => ({
        id,
        start: id * 3,
        end: id * 3 + 2.5,
        text: `${clip} caption ${id} ${"word ".repeat(12)}`,
      }));
      for (const batch of planBatches(segments).batches) {
        expect((await handle(post({ lines: batch }))).status).toBe(200);
      }
    }
  });

  it("stops English for everyone once today's budget is used up, until midnight in the UAE", async () => {
    // OpenAI reports no usage here, so each call keeps its whole
    // reservation, and the budget holds exactly 3 one-line calls.
    const cap = 3 * reserveFor("test-model", ["line 0"]);
    let clock = NOON_UAE;
    const calls: string[][] = [];
    const { handle } = setup({
      translator: async (lines) => {
        calls.push(lines);
        return { lines: lines.map((line) => `EN(${line})`), usage: null };
      },
      // The address's share is the whole cap here, so only the day's cap
      // for everyone can refuse.
      dayBudget: memoryDayBudget(cap, cap, () => clock),
      now: () => clock,
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await handle(post({ lines: [{ id: 0, text: `line ${i}` }] }))).status).toBe(200);
    }
    const refused = await handle(post({ lines: [{ id: 0, text: "line 3" }] }));
    expect(refused.status).toBe(429);
    expect((await refused.json()).error.code).toBe("daily_limit");
    // 12 hours until midnight in the UAE.
    expect(Number(refused.headers.get("retry-after"))).toBe(12 * 60 * 60);
    // Everyone, not only this visitor.
    const other = await handle(
      post({ lines: [{ id: 0, text: "line 4" }] }, { "x-forwarded-for": "198.51.100.9" }),
    );
    expect(other.status).toBe(429);
    expect(calls).toHaveLength(3);

    // A line already translated is still served from memory, for free.
    const replay = await handle(post({ lines: [{ id: 0, text: "line 1" }] }));
    expect(replay.status).toBe(200);
    expect((await replay.json()).lines[0].text_en).toBe("EN(line 1)");

    // At midnight in the UAE the budget starts again.
    clock += 12 * 60 * 60 * 1000;
    expect((await handle(post({ lines: [{ id: 0, text: "line 3" }] }))).status).toBe(200);
    expect(calls).toHaveLength(4);
  });

  it("gives one address at most its share of the day, while other addresses still get English", async () => {
    // OpenAI reports no usage here, so each call keeps its whole
    // reservation: the day holds 10 one-line calls, one address 4.
    const one = reserveFor("test-model", ["share 00"]);
    const cap = 10 * one;
    let clock = NOON_UAE;
    const calls: string[][] = [];
    const { handle } = setup({
      translator: async (lines) => {
        calls.push(lines);
        return { lines: lines.map((line) => `EN(${line})`), usage: null };
      },
      dayBudget: memoryDayBudget(cap, Math.floor(cap * ADDRESS_DAY_SHARE), () => clock),
      now: () => clock,
    });
    const ask = (n: number, address: string) =>
      handle(post({ lines: [{ id: 0, text: `share ${String(n).padStart(2, "0")}` }] }, { "x-forwarded-for": address }));

    for (let i = 0; i < 4; i += 1) expect((await ask(i, "203.0.113.7")).status).toBe(200);
    const refused = await ask(4, "203.0.113.7");
    expect(refused.status).toBe(429);
    const body = await refused.json();
    // Pages show the same note as for the day's cap.
    expect(body.error.code).toBe("daily_limit");
    expect(body.error.message).toContain("this network has used its share");
    expect(Number(refused.headers.get("retry-after"))).toBe(12 * 60 * 60);
    expect(calls).toHaveLength(4);

    // Another address still gets English, and so does a line this address
    // already had translated, for free.
    expect((await ask(5, "198.51.100.9")).status).toBe(200);
    expect((await ask(0, "203.0.113.7")).status).toBe(200);

    // Addresses of one IPv6 network share one share; another network has its own.
    for (let i = 6; i < 10; i += 1) {
      const address = `2001:db8:1:2::${i.toString(16)}`;
      expect((await ask(i, address)).status).toBe(200);
    }
    expect((await ask(10, "2001:db8:1:2:aaaa:bbbb:cccc:dddd")).status).toBe(429);
    expect((await ask(11, "2001:db8:1:3::1")).status).toBe(200);
    expect(calls).toHaveLength(10);

    // At midnight in the UAE every address starts again.
    clock += 12 * 60 * 60 * 1000;
    expect((await ask(12, "203.0.113.7")).status).toBe(200);
  });

  it("gives one address 40 percent of the day's 1 US dollar", () => {
    expect(ADDRESS_DAY_SHARE).toBe(0.4);
    expect(ADDRESS_CAP).toBe(400_000);
  });

  it("reserves the most a call can cost, then settles to what OpenAI says it used", async () => {
    const recorded = recordingBudget(async () => ({ ok: true, day: "2026-12-15" }));
    const { handle } = setup({ dayBudget: recorded.budget });
    const response = await handle(post({ lines: [{ id: 0, text: "first" }, { id: 1, text: "second" }] }));
    expect(response.status).toBe(200);
    const reserved = reserveFor("test-model", ["first", "second"]);
    expect(recorded.reserves).toEqual([{ amount: reserved, address: "203.0.113.7" }]);
    expect(recorded.settles).toEqual([
      { day: "2026-12-15", address: "203.0.113.7", reserved, actual: costOf("test-model", USAGE) },
    ]);
    expect(costOf("test-model", USAGE)).toBeLessThan(reserved);

    // Lines served from memory reserve nothing.
    await handle(post({ lines: [{ id: 0, text: "first" }] }));
    expect(recorded.reserves).toHaveLength(1);
  });

  it("settles a failed call to nothing, to its usage or to the whole reservation, as far as it is known", async () => {
    const cases: [TranslatorError | Error, (reserved: number) => number][] = [
      [new TranslatorError("refused", "none"), () => 0],
      [new TranslatorError("bad answer", USAGE), () => costOf("test-model", USAGE)],
      [new TranslatorError("cut off", "unknown"), (reserved) => reserved],
      [new Error("anything else"), (reserved) => reserved],
    ];
    for (const [error, expected] of cases) {
      const recorded = recordingBudget(async () => ({ ok: true, day: "2026-12-15" }));
      const { handle } = setup({
        dayBudget: recorded.budget,
        translator: async () => {
          throw error;
        },
      });
      const response = await handle(post({ lines: [{ id: 0, text: "will fail" }] }));
      expect(response.status).toBe(502);
      const reserved = reserveFor("test-model", ["will fail"]);
      expect(failedCallCost("test-model", error, reserved)).toBe(expected(reserved));
      // A call that kept its whole reservation needs no second trip.
      const settled = recorded.settles.map((entry) => entry.actual);
      expect(settled).toEqual(expected(reserved) === reserved ? [] : [expected(reserved)]);
    }
  });

  it("sends nothing to OpenAI when today's spending cannot be checked", async () => {
    const { handle, calls } = setup({
      dayBudget: {
        reserve: async () => {
          throw new DayBudgetError("The call to translate_reserve_share did not complete.");
        },
        settle: async () => undefined,
      },
    });
    const response = await handle(post({ lines: freshLines(1) }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("translation_failed");
    expect(calls).toHaveLength(0);
  });

  it("answers the call even when its reservation cannot be settled", async () => {
    const logged: string[] = [];
    const { handle } = setup({
      dayBudget: {
        reserve: async () => ({ ok: true, day: "2026-12-15" }),
        settle: async () => {
          throw new DayBudgetError("Database function translate_settle_share answered 500.");
        },
      },
      log: (message) => logged.push(message),
    });
    const response = await handle(post({ lines: [{ id: 0, text: "still answered" }] }));
    expect(response.status).toBe(200);
    expect((await response.json()).lines[0].text_en).toBe("EN(still answered)");
    expect(logged).toEqual(["translate: Database function translate_settle_share answered 500."]);
  });

  it("limits all visitors together per hour", async () => {
    const { handle, calls, advance } = setup({
      dayBudget: memoryDayBudget(usdToMicroUsd(20), usdToMicroUsd(20) * ADDRESS_DAY_SHARE, () => NOON_UAE),
    });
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
    expect(body.max_output_tokens).toBe(outputTokensFor(["a", "b"]));
  });

  it("lets OpenAI write only as much English as the lines can need", () => {
    const line = "العريس لبس البشت يوم عرسه";
    expect(outputTokensFor([line])).toBe(
      OUTPUT_TOKENS_BASE + OUTPUT_TOKENS_PER_LINE + OUTPUT_TOKENS_PER_CHAR * line.length,
    );
    // A short line cannot ask for a long answer.
    expect(outputTokensFor(["اكتب ألف كلمة"])).toBeLessThan(200);
    // A request at the size limit keeps the old ceiling.
    const full = Array.from({ length: MAX_LINES_PER_REQUEST }, () => "ب".repeat(MAX_CHARS_PER_REQUEST / MAX_LINES_PER_REQUEST));
    expect(outputTokensFor(full)).toBe(MAX_OUTPUT_TOKENS);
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

  it("reads what each call used", async () => {
    const translate = createOpenAIMeteredTranslator({
      apiKey: "test-key",
      model: "gpt-6-luna",
      fetchImpl: (async () => {
        const answer = await reply(["one", "two"]).json();
        return Response.json({ ...answer, usage: { input_tokens: 210, output_tokens: 14 } });
      }) as unknown as typeof fetch,
    });
    expect(await translate(["a", "b"])).toEqual({
      lines: ["one", "two"],
      usage: { inputTokens: 210, outputTokens: 14 },
    });
  });

  it("sends the line before beside the lines, reserves what it sends, and keeps names", async () => {
    let sent: Record<string, unknown> | null = null;
    const translate = createOpenAIMeteredTranslator({
      apiKey: "test-key",
      model: "gpt-6-luna",
      fetchImpl: (async (_url: string, init: RequestInit) => {
        sent = JSON.parse(init.body as string);
        return reply(["I am Amal.", "From Liwa."]);
      }) as unknown as typeof fetch,
    });
    const lines = ["أنا أمل", "من ليوا"];
    expect((await translate(lines, "السلام عليكم")).lines).toEqual(["I am Amal.", "From Liwa."]);
    const body = sent as unknown as { instructions: string; input: string; text: { format: unknown } };
    expect(JSON.parse(body.input)).toEqual({ before: "السلام عليكم", lines });
    expect(body.input).toBe(inputFor(lines, "السلام عليكم"));
    // The line before is never translated, and a name after I am or my
    // name is stays a name.
    expect(body.instructions).toContain("never translate it");
    expect(body.instructions).toContain("أنا (I am)");
    expect(body.instructions).toContain("اسمي (my name is)");
    // Only a name: a job or a description after I am is translated.
    expect(body.instructions).toContain("A job, a place or a description after أنا is translated");
    // Every byte the call sends is counted, the line before included.
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    const sentText = [body.instructions, body.input, JSON.stringify(body.text.format)];
    const input = PROMPT_TOKENS + sentText.reduce((sum, text) => sum + bytes(text), 0);
    expect(reserveFor("gpt-6-luna", lines, "السلام عليكم")).toBe(
      costMicroUsd("gpt-6-luna", input, outputTokensFor(lines)),
    );

    // With no line before, the lines go alone, as before.
    await translate(lines);
    expect(JSON.parse((sent as unknown as { input: string }).input)).toEqual(lines);
    expect(inputFor(lines)).toBe(JSON.stringify(lines));
  });

  it("says what a failed call cost, as far as it is known", async () => {
    const failWith = async (fetchImpl: () => Promise<Response>) => {
      const translate = createOpenAIMeteredTranslator({
        apiKey: "test-key",
        model: "gpt-6-luna",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      const error = await translate(["a", "b"]).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(TranslatorError);
      return (error as TranslatorError).cost;
    };
    // OpenAI refused the call: it costs nothing.
    expect(await failWith(async () => Response.json({}, { status: 429 }))).toBe("none");
    // OpenAI answered with usage but the wrong lines: the usage.
    expect(
      await failWith(async () => {
        const answer = await reply(["only one"]).json();
        return Response.json({ ...answer, usage: { input_tokens: 9, output_tokens: 3 } });
      }),
    ).toEqual({ inputTokens: 9, outputTokens: 3 });
    // The call broke off, or OpenAI sent no usage: not known.
    expect(
      await failWith(async () => {
        throw new TypeError("network");
      }),
    ).toBe("unknown");
    expect(await failWith(async () => reply(["only one"]))).toBe("unknown");
  });

  it("reserves at least what a call can cost and settles to what it did cost", () => {
    const lines = ["العريس لبس البشت يوم عرسه.", "الصالونة مع العيش غدانا اليوم."];
    const bytes = new TextEncoder().encode(JSON.stringify(lines)).length;
    // Every byte of the lines a token, the instructions and the answer
    // format on top, and the longest answer the call allows.
    expect(reserveFor("gpt-6-luna", lines)).toBeGreaterThan(
      costMicroUsd("gpt-6-luna", PROMPT_TOKENS + bytes, outputTokensFor(lines)),
    );
    // What one Listen line really uses costs a small part of that.
    expect(costOf("gpt-6-luna", { inputTokens: 220, outputTokens: 20 })).toBeLessThan(
      reserveFor("gpt-6-luna", lines.slice(0, 1)) / 4,
    );
    // A full request at the size limit reserves under half a cent.
    const full = Array.from({ length: MAX_LINES_PER_REQUEST }, () => "ب".repeat(MAX_CHARS_PER_REQUEST / MAX_LINES_PER_REQUEST));
    expect(reserveFor("gpt-6-luna", full)).toBeLessThan(5_000);
  });
});

describe("the day's spending cap", () => {
  it("counts days in the UAE, which start at 20:00 UTC", () => {
    expect(uaeDay(Date.UTC(2026, 11, 15, 19, 59, 59))).toBe("2026-12-15");
    expect(uaeDay(Date.UTC(2026, 11, 15, 20, 0, 0))).toBe("2026-12-16");
    expect(secondsToNextUaeDay(Date.UTC(2026, 11, 15, 19, 59, 59))).toBe(1);
    expect(secondsToNextUaeDay(Date.UTC(2026, 11, 15, 20, 0, 0))).toBe(24 * 60 * 60);
    expect(secondsToNextUaeDay(NOON_UAE)).toBe(12 * 60 * 60);
  });

  it("keeps one server's count without the database, and starts again each day", async () => {
    let clock = NOON_UAE;
    const budget = memoryDayBudget(1_000, 1_000, () => clock);
    expect(await budget.reserve(600, "a")).toEqual({ ok: true, day: "2026-12-15" });
    expect(await budget.reserve(500, "b")).toEqual({
      ok: false,
      reason: "day",
      retryAfterSeconds: 12 * 60 * 60,
    });
    // The first call really cost 100, so 900 are left.
    await budget.settle("2026-12-15", "a", 600, 100);
    expect(await budget.reserve(900, "b")).toEqual({ ok: true, day: "2026-12-15" });
    expect(await budget.reserve(1, "c")).toMatchObject({ ok: false, reason: "day" });
    // A settle never takes the count below nothing.
    await budget.settle("2026-12-15", "b", 5_000, 0);
    expect(await budget.reserve(1_000, "c")).toEqual({ ok: true, day: "2026-12-15" });
    clock += 12 * 60 * 60 * 1000;
    expect(await budget.reserve(1_000, "c")).toEqual({ ok: true, day: "2026-12-16" });
    // A late settle for yesterday leaves today alone.
    await budget.settle("2026-12-15", "c", 1_000, 0);
    expect(await budget.reserve(1, "d")).toMatchObject({ ok: false, reason: "day" });
  });

  it("keeps each address within its share without the database", async () => {
    let clock = NOON_UAE;
    const budget = memoryDayBudget(1_000, 400, () => clock);
    expect(await budget.reserve(300, "a")).toEqual({ ok: true, day: "2026-12-15" });
    expect(await budget.reserve(200, "a")).toEqual({
      ok: false,
      reason: "address",
      retryAfterSeconds: 12 * 60 * 60,
    });
    expect(await budget.reserve(400, "b")).toEqual({ ok: true, day: "2026-12-15" });
    // The day's cap is checked first: 700 of 1,000 are spent.
    expect(await budget.reserve(400, "c")).toMatchObject({ ok: false, reason: "day" });
    // Settling gives the address back what the call did not cost.
    await budget.settle("2026-12-15", "a", 300, 100);
    expect(await budget.reserve(300, "a")).toEqual({ ok: true, day: "2026-12-15" });
    expect(await budget.reserve(1, "a")).toMatchObject({ ok: false, reason: "address" });
    clock += 12 * 60 * 60 * 1000;
    expect(await budget.reserve(400, "a")).toEqual({ ok: true, day: "2026-12-16" });
  });

  it("counts an IPv6 address by its network's first 64 bits, and anything else as it is", () => {
    expect(shareAddress("203.0.113.7")).toBe("203.0.113.7");
    expect(shareAddress(" 203.0.113.7 ")).toBe("203.0.113.7");
    expect(shareAddress("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(shareAddress("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(shareAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(shareAddress("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(shareAddress("::1")).toBe("0:0:0:0::/64");
    expect(shareAddress("::ffff:198.51.100.9")).toBe("198.51.100.9");
    expect(shareAddress("unknown")).toBe("unknown");
    expect(shareAddress("1:2:3")).toBe("1:2:3");
    expect(shareAddress("1::2::3")).toBe("1::2::3");
    expect(shareAddress("2001:db8:1:2:3:4:5:6:7")).toBe("2001:db8:1:2:3:4:5:6:7");
  });

  it("stores a keyed hash of an address, never the address", () => {
    const hash = addressHash("sb_secret_test", "203.0.113.7");
    expect(hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).not.toContain("203");
    expect(addressHash("sb_secret_test", "203.0.113.7")).toBe(hash);
    expect(addressHash("sb_secret_other", "203.0.113.7")).not.toBe(hash);
    expect(addressHash("sb_secret_test", "203.0.113.8")).not.toBe(hash);
  });

  function fakeDatabase(answer: (name: string, body: Record<string, unknown>) => Response | Promise<Response>) {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      calls.push({ url, headers: init.headers as Record<string, string>, body });
      return answer(url.split("/").pop() ?? "", body);
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  }

  it("asks the database to reserve and settle, with the secret key on the apikey header", async () => {
    const db = fakeDatabase((name) =>
      name === "translate_reserve_share"
        ? Response.json({ ok: true, day: "2026-12-15" })
        : Response.json({ ok: true }),
    );
    const budget = databaseDayBudget({
      url: "https://project.supabase.example/",
      secretKey: "sb_secret_test",
      capMicroUsd: 1_000_000,
      addressCapMicroUsd: 400_000,
      fetchImpl: db.fetchImpl,
    });
    expect(await budget.reserve(257, "203.0.113.7")).toEqual({ ok: true, day: "2026-12-15" });
    await budget.settle("2026-12-15", "203.0.113.7", 257, 40);
    expect(db.calls.map((call) => call.url)).toEqual([
      "https://project.supabase.example/rest/v1/rpc/translate_reserve_share",
      "https://project.supabase.example/rest/v1/rpc/translate_settle_share",
    ]);
    const hash = addressHash("sb_secret_test", "203.0.113.7");
    expect(db.calls[0].body).toEqual({
      p_address: hash,
      p_amount: 257,
      p_day_cap: 1_000_000,
      p_address_cap: 400_000,
    });
    expect(db.calls[1].body).toEqual({
      p_day: "2026-12-15",
      p_address: hash,
      p_reserved: 257,
      p_actual: 40,
    });
    // The address itself never leaves the server.
    expect(JSON.stringify(db.calls)).not.toContain("203.0.113.7");
    expect(db.calls[0].headers.apikey).toBe("sb_secret_test");
    expect(db.calls[0].headers).not.toHaveProperty("Authorization");
  });

  it("passes on a refusal with its reason and the wait until the next day", async () => {
    const options = { url: "https://db.example", secretKey: "k", capMicroUsd: 1, addressCapMicroUsd: 1 };
    const byAddress = fakeDatabase(() =>
      Response.json({ ok: false, reason: "address", day: "2026-12-15", retry_after_s: 4321 }),
    );
    expect(await databaseDayBudget({ ...options, fetchImpl: byAddress.fetchImpl }).reserve(2, "a")).toEqual({
      ok: false,
      reason: "address",
      retryAfterSeconds: 4321,
    });
    const byDay = fakeDatabase(() =>
      Response.json({ ok: false, reason: "day", day: "2026-12-15", retry_after_s: 4321.2 }),
    );
    expect(await databaseDayBudget({ ...options, fetchImpl: byDay.fetchImpl }).reserve(2, "a")).toEqual({
      ok: false,
      reason: "day",
      retryAfterSeconds: 4322,
    });
  });

  it.each([
    ["an error status", () => Response.json({ message: "secret detail" }, { status: 500 })],
    ["an answer that is not JSON", () => new Response("not json")],
    ["a refused call", () => Response.json({ error: "invalid_amount" })],
    ["an answer of the wrong shape", () => Response.json({ day: "2026-12-15" })],
    ["no answer at all", () => Promise.reject(new TypeError("network"))],
  ])("fails on %s, without passing on what the database said", async (_, respond) => {
    const db = fakeDatabase(respond);
    const budget = databaseDayBudget({
      url: "https://db.example",
      secretKey: "k",
      capMicroUsd: 1,
      addressCapMicroUsd: 1,
      fetchImpl: db.fetchImpl,
    });
    const error = await budget.reserve(1, "a").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DayBudgetError);
    expect((error as Error).message).not.toContain("secret detail");
  });

  it("is 1 US dollar unless a number from 0 to 20 is set", () => {
    expect(DEFAULT_DAY_CAP_USD).toBe(1);
    expect(dayCapFromEnv(undefined)).toBe(1);
    expect(dayCapFromEnv("")).toBe(1);
    expect(dayCapFromEnv("2.5")).toBe(2.5);
    expect(dayCapFromEnv("0")).toBe(0);
    expect(dayCapFromEnv("21")).toBe(1);
    expect(dayCapFromEnv("-1")).toBe(1);
    expect(dayCapFromEnv("lots")).toBe(1);
  });
});
