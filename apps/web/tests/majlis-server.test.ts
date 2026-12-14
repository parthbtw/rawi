import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi, type Mock } from "vitest";
import { linesBudget, questionBudget } from "@/lib/majlis/budget";
import { costMicroUsd, maxOutputTokens, PROMPT_TOKENS } from "@/lib/majlis/cost";
import { LATE_LINES_MS, SAFETY_POLL_MS } from "@/lib/majlis/feed";
import {
  coverage,
  createMajlisHandlers,
  parseIncomingLines,
  textKey,
  type MajlisDeps,
} from "@/lib/majlis/handlers";
import { candidateCodes, hashToken, isHostToken, newHostToken, newTopic } from "@/lib/majlis/ids";
import {
  READING_LANGUAGES,
  isPickableLanguage,
  isTranslationLanguage,
  translationLanguages,
} from "@/lib/majlis/languages";
import {
  BACKFILL_CLAIM_S,
  BACKFILL_LINES,
  BATCH_TRANSLATE_TIMEOUT_MS,
  DEFAULT_DAY_CAP_USD,
  DEFAULT_ROOM_CAP_USD,
  MAX_BODY_BYTES,
  MAX_LINE_CHARS,
  MAX_LINES_PER_REQUEST,
  MAX_QUESTION_CHARS,
  ROOMS_PER_ADDRESS,
  SUPABASE_TIMEOUT_MS,
} from "@/lib/majlis/limits";
import {
  bearerToken,
  clientAddress,
  isCrossSite,
  readJson,
} from "@/lib/majlis/http";
import {
  type CallText,
  createOpenAIMajlisTranslator,
  linesCallText,
  MAX_TRANSLATION_CHARS,
  MajlisTranslatorError,
  questionCallText,
  type MajlisTranslator,
} from "@/lib/majlis/openai";
import { capFromEnv } from "@/lib/majlis/server";
import { createStore, type MajlisStore } from "@/lib/majlis/store";
import { createSupabaseServer, SupabaseError } from "@/lib/majlis/supabase";
import type { MajlisLine, MajlisRoom } from "@/lib/majlis/types";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";
import { maxDuration as backfillMaxDuration } from "@/app/api/majlis/rooms/[roomId]/backfill/route";
import { maxDuration as linesMaxDuration } from "@/app/api/majlis/rooms/[roomId]/lines/route";

const ROOM_ID = "0b6f8f0e-8a8e-4d0c-9d43-1f0a2b3c4d5e";
const READER_ID = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const QUESTION_ID = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const TOKEN = "A".repeat(43);
const TOPIC = "majlis-abcdefghijklmnopqrstuv";

function room(overrides: Partial<MajlisRoom> = {}): MajlisRoom {
  return {
    id: ROOM_ID,
    code: "123456",
    topic: TOPIC,
    title: null,
    status: "open",
    created_at: "2026-12-14T10:00:00Z",
    expires_at: "2026-12-15T10:00:00Z",
    saved: false,
    line_count: 0,
    phones: 3,
    langs: ["en"],
    ...overrides,
  };
}

function line(seq: number, ar: string, tr: Record<string, string> = {}): MajlisLine {
  return { seq, ar, tr, terms: [], src: "mic", start: null, end: null };
}

type FakeStore = Record<keyof MajlisStore, Mock>;

// A stand-in for the database: every function answers what the test sets.
function fakeStore(overrides: Partial<FakeStore> = {}): FakeStore {
  const store: FakeStore = {
    createRoom: vi.fn(async () => ({ ok: true, room: room() })),
    join: vi.fn(async () => ({ ok: true, room: room(), lines: [] })),
    touchReader: vi.fn(async () => ({ ok: true, room: room() })),
    roomPublic: vi.fn(async () => ({ ok: true, room: room(), questions: [] })),
    linesAfter: vi.fn(async () => ({
      ok: true,
      room: { status: "open", line_count: 0, phones: 0 },
      lines: [],
    })),
    beginLines: vi.fn(async () => ({
      ok: true,
      topic: TOPIC,
      existing: [],
      langs: ["en", "hi"],
      cached: {},
      missing: true,
      reserved: 500,
      phones: 3,
      gap_ms: 400,
    })),
    commitLines: vi.fn(async (args: { lines: { seq: number; ar: string; tr: Record<string, string>; terms: string[] }[] }) => ({
      ok: true,
      inserted: args.lines.length,
      lines: args.lines.map((item) => ({
        seq: item.seq,
        ar: item.ar,
        tr: item.tr,
        terms: item.terms,
        src: "mic",
        start: null,
        end: null,
      })),
    })),
    reserve: vi.fn(async () => true),
    beginBackfill: vi.fn(async () => ({ ok: true, todo: [] })),
    addTranslations: vi.fn(async (args: { items: { seq: number; text_out: string }[] }) => ({
      ok: true,
      updated: args.items.length,
      lines: args.items.map((item) => line(item.seq, "ar", { ur: item.text_out })),
    })),
    cacheGet: vi.fn(async () => ({})),
    cachePut: vi.fn(async () => 0),
    hostView: vi.fn(async () => ({
      ok: true,
      room: { ...room(), code_expires_at: "", cap_micro_usd: 1, spent_micro_usd: 0, question_count: 0 },
      questions: [],
    })),
    hostAction: vi.fn(async () => ({ ok: true, room: room({ status: "ended" }) })),
    beginQuestion: vi.fn(async () => ({ ok: true, reserved: 100 })),
    commitQuestion: vi.fn(async () => ({ ok: true, id: QUESTION_ID, status: "pending", ar: null })),
    decideQuestion: vi.fn(async () => ({
      ok: true,
      changed: true,
      topic: TOPIC,
      question: {
        id: QUESTION_ID,
        lang: "en",
        text: "Why?",
        ar: "لماذا؟",
        status: "approved",
        decided_at: "2026-12-14T10:05:00Z",
      },
    })),
  };
  return { ...store, ...overrides };
}

// A stand-in for OpenAI. It never calls the network.
function fakeTranslator(overrides: Partial<MajlisTranslator> = {}): MajlisTranslator & {
  translateLines: ReturnType<typeof vi.fn>;
  translateQuestion: ReturnType<typeof vi.fn>;
} {
  return {
    model: "gpt-6-luna",
    translateLines: vi.fn(async (request: { lines: string[]; languages: string[] }) => ({
      translations: Object.fromEntries(
        request.languages.map((lang) => [lang, request.lines.map((text) => `${lang}:${text}`)]),
      ),
      usage: { inputTokens: 100, outputTokens: 50 },
    })),
    translateQuestion: vi.fn(async () => ({
      arabic: "سؤال",
      usage: { inputTokens: 40, outputTokens: 10 },
    })),
    ...overrides,
  } as never;
}

function setup(options: {
  store?: FakeStore | null;
  translator?: MajlisTranslator | null;
  broadcast?: MajlisDeps["broadcast"];
} = {}) {
  const store = options.store === undefined ? fakeStore() : options.store;
  const broadcast = options.broadcast ?? vi.fn(async () => {});
  const translator = options.translator === undefined ? fakeTranslator() : options.translator;
  const deps: MajlisDeps = {
    store: store as unknown as MajlisStore,
    broadcast,
    translator,
    realtime: { url: "https://example.supabase.co", key: "sb_publishable_test" },
    roomCapMicroUsd: 500_000,
    dayCapMicroUsd: 2_000_000,
    limiters: {
      rooms: new FixedWindowLimiter(ROOMS_PER_ADDRESS, 60_000),
      wrongCodes: new FixedWindowLimiter(3, 60_000),
      readers: new FixedWindowLimiter(1000, 60_000),
      reads: new FixedWindowLimiter(1000, 60_000),
      hosts: new FixedWindowLimiter(1000, 60_000),
    },
    now: () => 1_000_000,
  };
  return { handlers: createMajlisHandlers(deps), store, broadcast, translator };
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://rawi.example${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.1", ...headers },
    body: JSON.stringify(body),
  });
}

function get(path: string, headers: Record<string, string> = {}) {
  return new Request(`https://rawi.example${path}`, {
    headers: { "x-forwarded-for": "10.0.0.1", ...headers },
  });
}

const host = { authorization: `Bearer ${TOKEN}` };

describe("Majlis languages", () => {
  it("starts with English, Hindi and Urdu, with Arabic as the source", () => {
    expect(READING_LANGUAGES.map((language) => language.code)).toEqual(["en", "hi", "ur"]);
    expect(isPickableLanguage("ar")).toBe(true);
    expect(isTranslationLanguage("ar")).toBe(false);
    expect(isPickableLanguage("fr")).toBe(false);
    expect(translationLanguages(["ur", "ar", "en", "ur"])).toEqual(["en", "ur"]);
  });
});

describe("Majlis ids and costs", () => {
  it("makes host tokens, topics and distinct 6 digit codes", () => {
    const token = newHostToken();
    expect(isHostToken(token)).toBe(true);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(newTopic()).toMatch(/^majlis-[A-Za-z0-9_-]{22}$/);
    const codes = candidateCodes(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[0-9]{6}$/);
  });

  it("prices input and output tokens apart, with a margin, rounding up", () => {
    // gpt-6-luna: 0.10 USD in and 0.50 USD out per million tokens, plus 10 percent.
    expect(costMicroUsd("gpt-6-luna", 1000, 1000)).toBe(Math.ceil((100 + 500) * 1.1));
    expect(costMicroUsd("gpt-6-luna", 1_000_000, 0)).toBe(110_000);
    expect(costMicroUsd("gpt-6-luna", 0, 1_000_000)).toBe(550_000);
    expect(costMicroUsd("gpt-6-luna", 1, 0)).toBe(1);
    expect(costMicroUsd("unknown-model", 1000, 0)).toBeGreaterThan(costMicroUsd("gpt-6-luna", 1000, 0));
    // The output cap: 300 tokens, plus 2.5 per character in each language.
    expect(maxOutputTokens(100, 1)).toBe(550);
    expect(maxOutputTokens(100, 3)).toBe(1050);
    expect(maxOutputTokens(0, 0)).toBe(300);
    expect(maxOutputTokens(100_000, 3)).toBe(16_000);
  });

  it("caps a room at 0.50 US dollars and all rooms at 0.75 US dollars a day", () => {
    expect(DEFAULT_ROOM_CAP_USD).toBe(0.5);
    expect(DEFAULT_DAY_CAP_USD).toBe(0.75);
  });

  it("reads spending caps from the environment only when they are sensible", () => {
    expect(capFromEnv(undefined, 0.5, 5)).toBe(0.5);
    expect(capFromEnv("1.25", 0.5, 5)).toBe(1.25);
    expect(capFromEnv("500", 0.5, 5)).toBe(0.5);
    expect(capFromEnv("-1", 0.5, 5)).toBe(0.5);
    expect(capFromEnv("abc", 0.5, 5)).toBe(0.5);
  });
});

describe("Majlis line parsing", () => {
  it("keys lines by their trimmed text with single spaces", () => {
    expect(textKey("  مرحبا   بكم \n")).toBe("مرحبا بكم");
  });

  it("accepts finished lines and refuses bad ones", () => {
    const ok = parseIncomingLines({
      lines: [{ seq: 0, ar: " مرحبا ", src: "clip", start: 1.23456, end: 2 }],
    });
    expect(ok).toEqual({
      ok: true,
      lines: [{ seq: 0, ar: "مرحبا", src: "clip", start: 1.235, end: 2 }],
    });
    expect(parseIncomingLines({ lines: [] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: -1, ar: "x" }] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: 1, ar: "x" }, { seq: 1, ar: "y" }] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: 1, ar: "  " }] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: 1, ar: "x", src: "radio" }] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: 1, ar: "x", start: -2 }] }).ok).toBe(false);
    const many = Array.from({ length: MAX_LINES_PER_REQUEST + 1 }, (_, seq) => ({ seq, ar: "x" }));
    const tooMany = parseIncomingLines({ lines: many });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.response.status).toBe(413);
  });

  it("says whether every line has every language", () => {
    expect(coverage([{ tr: { en: "a", hi: "b" } }], ["en", "hi"])).toBe("all");
    expect(coverage([{ tr: { en: "a" } }], ["en", "hi"])).toBe("partial");
    expect(coverage([{ tr: {} }], ["en"])).toBe("none");
    expect(coverage([{ tr: {} }], [])).toBe("all");
  });
});

describe("Majlis rooms", () => {
  it("starts a room and gives the host a token the database never sees", async () => {
    const { handlers, store } = setup();
    const response = await handlers.createRoom(post("/api/majlis/rooms", { title: " Liwa " }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(isHostToken(body.host_token)).toBe(true);
    expect(body.realtime).toEqual({ url: "https://example.supabase.co", key: "sb_publishable_test" });
    const args = store!.createRoom.mock.calls[0][0] as Record<string, unknown>;
    expect(args.hostHash).toBe(hashToken(body.host_token));
    expect(JSON.stringify(args)).not.toContain(body.host_token);
    expect(args.title).toBe("Liwa");
    expect(args.stageLangs).toEqual(["en"]);
    expect((args.codes as string[]).length).toBe(8);
  });

  it("refuses other sites, bad languages and too many rooms from one address", async () => {
    const { handlers } = setup();
    const cross = await handlers.createRoom(
      post("/api/majlis/rooms", {}, { origin: "https://elsewhere.example", host: "rawi.example" }),
    );
    expect(cross.status).toBe(403);
    const badLang = await handlers.createRoom(post("/api/majlis/rooms", { stage_langs: ["fr"] }));
    expect(badLang.status).toBe(400);
    for (let i = 0; i < ROOMS_PER_ADDRESS - 1; i += 1) {
      expect((await handlers.createRoom(post("/api/majlis/rooms", {}))).status).toBe(201);
    }
    const limited = await handlers.createRoom(post("/api/majlis/rooms", {}));
    expect(limited.status).toBe(429);
  });

  it("answers 503 when no database is configured", async () => {
    const { handlers } = setup({ store: null });
    const response = await handlers.createRoom(post("/api/majlis/rooms", {}));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("majlis_unavailable");
  });

  it("answers 503 when the database does not answer", async () => {
    const store = fakeStore({
      createRoom: vi.fn(async () => {
        throw new SupabaseError("down", 0);
      }),
    });
    const { handlers } = setup({ store });
    const response = await handlers.createRoom(post("/api/majlis/rooms", {}));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("storage_failed");
  });
});

describe("Majlis join", () => {
  it("joins by code, makes a reader id and returns the backfill", async () => {
    const store = fakeStore({
      join: vi.fn(async () => ({ ok: true, room: room(), lines: [line(0, "مرحبا")] })),
    });
    const { handlers } = setup({ store });
    const response = await handlers.join(post("/api/majlis/join", { code: "123 456", lang: "hi" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.lines).toHaveLength(1);
    expect(body.reader_id).toMatch(/^[0-9a-f-]{36}$/);
    const args = store.join.mock.calls[0][0] as Record<string, unknown>;
    expect(args.code).toBe("123456");
    expect(args.lang).toBe("hi");
  });

  it("counts wrong codes and stops an address that keeps guessing", async () => {
    const store = fakeStore({ join: vi.fn(async () => ({ ok: false, error: "not_found" })) });
    const { handlers } = setup({ store });
    for (let i = 0; i < 3; i += 1) {
      const wrong = await handlers.join(post("/api/majlis/join", { code: "000000", lang: "en" }));
      expect(wrong.status).toBe(404);
      // The join page marks the code wrong on this code (JoinFlow).
      expect((await wrong.json()).error.code).toBe("room_not_found");
    }
    const blocked = await handlers.join(post("/api/majlis/join", { code: "000000", lang: "en" }));
    expect(blocked.status).toBe(429);
  });

  it("counts only a code that matches no room as wrong", async () => {
    // A right code for a room that has ended or is full is not a guess.
    const answers = [
      { ok: true, room: room(), lines: [] },
      { ok: false, error: "ended" },
      { ok: false, error: "room_full" },
    ];
    let call = 0;
    const store = fakeStore({ join: vi.fn(async () => answers[call++ % answers.length]) as never });
    const { handlers } = setup({ store });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await handlers.join(post("/api/majlis/join", { code: "123456", lang: "en" }));
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 409, 409, 200, 409, 409]);
  });

  it("refuses a bad code or language before asking the database", async () => {
    const { handlers, store } = setup();
    expect((await handlers.join(post("/api/majlis/join", { code: "12345", lang: "en" }))).status).toBe(400);
    expect((await handlers.join(post("/api/majlis/join", { code: "123456", lang: "xx" }))).status).toBe(400);
    expect(store!.join).not.toHaveBeenCalled();
  });
});

describe("Majlis lines", () => {
  const send = (body: unknown, headers: Record<string, string> = host) =>
    post(`/api/majlis/rooms/${ROOM_ID}/lines`, body, headers);

  it("translates new lines once into every language in use and sends them to the room", async () => {
    const { handlers, store, broadcast, translator } = setup();
    const response = await handlers.sendLines(
      send({ lines: [{ seq: 0, ar: "العريس لبس البشت" }, { seq: 1, ar: "غدانا اليوم" }] }),
      ROOM_ID,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.translated).toBe("all");
    expect(body.reason).toBeNull();
    expect(body.delivered).toBe(true);
    expect(body.lines[0].tr).toEqual({ en: "en:العريس لبس البشت", hi: "hi:العريس لبس البشت" });
    expect(body.lines[0].terms).toContain("bisht");
    // One call for both lines and both languages.
    expect(translator!.translateLines).toHaveBeenCalledTimes(1);
    expect((translator as ReturnType<typeof fakeTranslator>).translateLines.mock.calls[0][0]).toMatchObject({
      lines: ["العريس لبس البشت", "غدانا اليوم"],
      languages: ["en", "hi"],
    });
    const begin = store!.beginLines.mock.calls[0][0] as Record<string, unknown>;
    expect(begin.hostHash).toBe(hashToken(TOKEN));
    expect(begin.reserve).toBeGreaterThan(0);
    const commit = store!.commitLines.mock.calls[0][0] as Record<string, unknown>;
    expect(commit.actual).toBe(costMicroUsd("gpt-6-luna", 100, 50));
    expect(commit.fresh).toEqual([]);
    expect(broadcast).toHaveBeenCalledWith(TOPIC, "lines", expect.objectContaining({ v: 1, phones: 3 }));
  });

  it("uses cached clip translations and keeps fresh clip translations", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [],
        langs: ["en", "ur"],
        cached: { "سطر من المقطع": { en: "A clip line" } },
        missing: true,
        reserved: 500,
        phones: 1,
        gap_ms: 400,
      })),
    });
    const { handlers, translator } = setup({ store });
    const response = await handlers.sendLines(
      send({ lines: [{ seq: 4, ar: "سطر من المقطع", src: "clip" }] }),
      ROOM_ID,
    );
    const body = await response.json();
    expect(body.lines[0].tr).toEqual({ en: "A clip line", ur: "ur:سطر من المقطع" });
    expect((translator as ReturnType<typeof fakeTranslator>).translateLines.mock.calls[0][0].languages).toEqual(["ur"]);
    const commit = store.commitLines.mock.calls[0][0] as Record<string, unknown>;
    expect(commit.fresh).toEqual([{ text_key: "سطر من المقطع", lang: "ur", text_out: "ur:سطر من المقطع" }]);
  });

  it("keeps a clip translation once when one batch has the same clip line twice", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [],
        langs: ["en", "ur"],
        cached: {},
        missing: true,
        reserved: 500,
        phones: 1,
        gap_ms: 400,
      })),
    });
    // Each place in the call gets its own answer, so the test can see
    // which one is kept.
    const translator = fakeTranslator({
      translateLines: vi.fn(async (request: { lines: string[]; languages: string[] }) => ({
        translations: Object.fromEntries(
          request.languages.map((lang) => [
            lang,
            request.lines.map((text, place) => `${lang}:${place}:${text}`),
          ]),
        ),
        usage: { inputTokens: 100, outputTokens: 50 },
      })),
    });
    const { handlers } = setup({ store, translator });
    const response = await handlers.sendLines(
      send({
        lines: [
          { seq: 4, ar: "نعم", src: "clip" },
          { seq: 5, ar: "نعم", src: "clip" },
          { seq: 6, ar: "سطر آخر", src: "clip" },
        ],
      }),
      ROOM_ID,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    // Every line still shows its own translation.
    expect(body.lines.map((item: { tr: Record<string, string> }) => item.tr.en)).toEqual([
      "en:0:نعم",
      "en:1:نعم",
      "en:2:سطر آخر",
    ]);
    const commit = store.commitLines.mock.calls[0][0] as Record<string, unknown>;
    expect(commit.fresh).toEqual([
      { text_key: "نعم", lang: "en", text_out: "en:0:نعم" },
      { text_key: "نعم", lang: "ur", text_out: "ur:0:نعم" },
      { text_key: "سطر آخر", lang: "en", text_out: "en:2:سطر آخر" },
      { text_key: "سطر آخر", lang: "ur", text_out: "ur:2:سطر آخر" },
    ]);
  });

  it("sends Arabic only, and says why, when the budget is spent", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [],
        langs: ["en"],
        cached: {},
        missing: true,
        reserved: 0,
        phones: 1,
        gap_ms: 400,
      })),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID)).json();
    expect(body.translated).toBe("none");
    expect(body.reason).toBe("budget");
    expect(translator!.translateLines).not.toHaveBeenCalled();
  });

  it("sends Arabic only when there is no OpenAI key", async () => {
    const { handlers } = setup({ translator: null });
    const body = await (await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID)).json();
    expect(body.reason).toBe("unavailable");
    expect(body.lines[0].ar).toBe("نص");
  });

  it("still stores and sends lines when the translation call fails, and charges the reservation", async () => {
    const translator = fakeTranslator({
      translateLines: vi.fn(async () => {
        throw new MajlisTranslatorError("timeout");
      }),
    });
    const { handlers, store } = setup({ translator });
    const body = await (await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID)).json();
    expect(body.reason).toBe("failed");
    expect(body.lines).toHaveLength(1);
    expect((store!.commitLines.mock.calls[0][0] as Record<string, unknown>).actual).toBe(500);
  });

  it("sends lines that already exist again without translating or storing them twice", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [line(0, "نص", { en: "Text" })],
        langs: [],
        cached: {},
        reserved: 0,
        phones: 2,
      })),
    });
    const { handlers, translator, broadcast } = setup({ store });
    const body = await (await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID)).json();
    expect(body.lines).toEqual([line(0, "نص", { en: "Text" })]);
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(store.commitLines).not.toHaveBeenCalled();
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it("answers too_soon with the wait, and refuses a missing or wrong token", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({ ok: false, error: "too_soon", retryAfterMs: 250 })),
    });
    const { handlers } = setup({ store });
    const soon = await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID);
    expect(soon.status).toBe(429);
    expect((await soon.json()).error.retry_after_ms).toBe(250);
    const noToken = await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }, {}), ROOM_ID);
    expect(noToken.status).toBe(403);
    const forbidden = setup({
      store: fakeStore({ beginLines: vi.fn(async () => ({ ok: false, error: "forbidden" })) }),
    });
    const wrong = await forbidden.handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID);
    expect(wrong.status).toBe(403);
  });

  it("reports a failed broadcast so the host page can send again", async () => {
    const broadcast = vi.fn(async () => {
      throw new SupabaseError("Broadcast answered 500.", 500);
    });
    const { handlers } = setup({ broadcast });
    const body = await (await handlers.sendLines(send({ lines: [{ seq: 0, ar: "نص" }] }), ROOM_ID)).json();
    expect(body.delivered).toBe(false);
    expect(body.lines).toHaveLength(1);
  });

  it("serves lines after a position with a one second CDN cache", async () => {
    const { handlers, store } = setup();
    const response = await handlers.linesAfter(
      get(`/api/majlis/rooms/${ROOM_ID}/lines?after=4&limit=50`),
      ROOM_ID,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("vercel-cdn-cache-control")).toBe("max-age=1");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(store!.linesAfter.mock.calls[0][0]).toMatchObject({ after: 4, limit: 50 });
    const bad = await handlers.linesAfter(get(`/api/majlis/rooms/${ROOM_ID}/lines?after=x`), ROOM_ID);
    expect(bad.status).toBe(400);
    const missing = await handlers.linesAfter(get("/api/majlis/rooms/nope/lines"), "nope");
    expect(missing.status).toBe(404);
  });
});

describe("Majlis late joiners", () => {
  const ask = (lang: string) =>
    post(`/api/majlis/rooms/${ROOM_ID}/backfill`, { reader_id: READER_ID, lang });

  it("translates earlier lines into a new language once", async () => {
    const store = fakeStore({
      beginBackfill: vi.fn(async () => ({
        ok: true,
        todo: [
          { seq: 0, ar: "أول" },
          { seq: 1, ar: "ثاني" },
        ],
        claimed_at: "2026-12-14T01:55:00.123456+00:00",
      })),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.backfill(ask("ur"), ROOM_ID)).json();
    expect(body.lines).toHaveLength(2);
    expect(body.remaining).toBe(false);
    expect((translator as ReturnType<typeof fakeTranslator>).translateLines.mock.calls[0][0].languages).toEqual(["ur"]);
    expect(store.addTranslations.mock.calls[0][0]).toMatchObject({
      lang: "ur",
      items: [
        { seq: 0, text_out: "ur:أول" },
        { seq: 1, text_out: "ur:ثاني" },
      ],
      // Only this request's claim ends.
      claimedAt: "2026-12-14T01:55:00.123456+00:00",
    });
  });

  it("claims earlier lines for longer than the request that translates them can run", () => {
    // After it claims the lines, a request may wait for the claim's answer,
    // the reservation and the commit, each up to SUPABASE_TIMEOUT_MS, and
    // for the translation. The claim must outlast all of it with room to
    // spare, or a waiting phone could take the claim and pay for the same
    // lines again.
    const longest = 3 * SUPABASE_TIMEOUT_MS + BATCH_TRANSLATE_TIMEOUT_MS;
    expect(BACKFILL_CLAIM_S * 1000).toBeGreaterThanOrEqual(longest + 10_000);
    // Vercel stops the route at its maxDuration, so no request outlives it.
    expect(backfillMaxDuration).toBeLessThanOrEqual(BACKFILL_CLAIM_S);
  });

  it("watches for late lines for as long as the host's request and the phone's next check can take", () => {
    // A host's request that began before a phone joined ends within the
    // lines route's maxDuration; its lines reach the phone at once, or by
    // the next safety check, which is spread by up to a quarter.
    expect(LATE_LINES_MS).toBeGreaterThanOrEqual(linesMaxDuration * 1000 + SAFETY_POLL_MS * 1.25);
  });

  it("tells a phone to wait while another phone's request does the work", async () => {
    const store = fakeStore({
      beginBackfill: vi.fn(async () => ({ ok: true, busy: true, retry_after_ms: 1200 })),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.backfill(ask("ur"), ROOM_ID)).json();
    expect(body).toMatchObject({ busy: true, retry_after_ms: 1200, lines: [] });
    expect(translator!.translateLines).not.toHaveBeenCalled();
  });

  it("asks for more while full pages remain, and needs nothing for Arabic", async () => {
    const todo = Array.from({ length: BACKFILL_LINES }, (_, seq) => ({ seq, ar: `سطر ${seq}` }));
    const store = fakeStore({ beginBackfill: vi.fn(async () => ({ ok: true, todo })) });
    const { handlers } = setup({ store });
    expect((await (await handlers.backfill(ask("en"), ROOM_ID)).json()).remaining).toBe(true);
    const arabic = await (await handlers.backfill(ask("ar"), ROOM_ID)).json();
    expect(arabic).toMatchObject({ lines: [], remaining: false });
  });

  it("does not tell the phone to ask again after a failed translation", async () => {
    const todo = Array.from({ length: BACKFILL_LINES }, (_, seq) => ({ seq, ar: `سطر ${seq}` }));
    const store = fakeStore({ beginBackfill: vi.fn(async () => ({ ok: true, todo })) });
    const translator = fakeTranslator({
      translateLines: vi.fn(async () => {
        throw new MajlisTranslatorError("timed out");
      }),
    });
    const { handlers } = setup({ store, translator });
    const body = await (await handlers.backfill(ask("en"), ROOM_ID)).json();
    expect(body).toMatchObject({ lines: [], remaining: false, reason: "failed" });
  });

  it("ends the claim when the budget is spent", async () => {
    const store = fakeStore({
      beginBackfill: vi.fn(async () => ({
        ok: true,
        todo: [{ seq: 0, ar: "أول" }],
        claimed_at: "2026-12-14T01:56:00+00:00",
      })),
      reserve: vi.fn(async () => false),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.backfill(ask("hi"), ROOM_ID)).json();
    expect(body.reason).toBe("budget");
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(store.addTranslations).toHaveBeenCalledWith(
      expect.objectContaining({ items: [], reserved: 0, actual: 0, claimedAt: "2026-12-14T01:56:00+00:00" }),
    );
  });
});

describe("Majlis clip preparation", () => {
  it("translates only what the cache lacks, for the host only", async () => {
    const store = fakeStore({
      cacheGet: vi.fn(async () => ({ "سطر أول": { en: "First", hi: "पहला", ur: "پہلا" } })),
    });
    const { handlers, translator } = setup({ store });
    const response = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر أول", " سطر  ثاني "] }, host),
      ROOM_ID,
    );
    expect(await response.json()).toEqual({ ready: 2, total: 2, reason: null });
    expect((translator as ReturnType<typeof fakeTranslator>).translateLines.mock.calls[0][0].lines).toEqual(["سطر ثاني"]);
    expect(store.cacheGet.mock.calls[0][0]).toMatchObject({ roomId: ROOM_ID });
    const put = store.cachePut.mock.calls[0][0] as { roomId: string; items: { text_key: string }[] };
    expect(put.roomId).toBe(ROOM_ID);
    expect(put.items).toHaveLength(3);
    expect(put.items.every((item) => item.text_key === "سطر ثاني")).toBe(true);
    expect(put.items.every((item) => !("pinned" in item))).toBe(true);
    const anyone = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر"] }),
      ROOM_ID,
    );
    expect(anyone.status).toBe(403);
  });
});

describe("Majlis questions", () => {
  it("translates a visitor's question to standard Arabic for the host", async () => {
    const { handlers, store, translator } = setup();
    const response = await handlers.ask(
      post(`/api/majlis/rooms/${ROOM_ID}/questions`, {
        reader_id: READER_ID,
        lang: "hi",
        text: " बिश्त किससे बनता है? ",
      }),
      ROOM_ID,
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ question: { id: QUESTION_ID, status: "pending" } });
    expect((translator as ReturnType<typeof fakeTranslator>).translateQuestion.mock.calls[0][0]).toMatchObject({
      text: "बिश्त किससे बनता है?",
      language: "hi",
    });
    expect(store!.commitQuestion.mock.calls[0][0]).toMatchObject({ textAr: "سؤال", reserved: 100 });
  });

  it("refuses questions over the length limit", async () => {
    const { handlers } = setup();
    const response = await handlers.ask(
      post(`/api/majlis/rooms/${ROOM_ID}/questions`, {
        reader_id: READER_ID,
        lang: "en",
        text: "a".repeat(MAX_QUESTION_CHARS + 1),
      }),
      ROOM_ID,
    );
    expect(response.status).toBe(400);
  });

  it("sends an approved question to the room, and only then", async () => {
    const { handlers, broadcast } = setup();
    const response = await handlers.decide(
      post(`/api/majlis/rooms/${ROOM_ID}/questions/${QUESTION_ID}`, { decision: "approved" }, host),
      ROOM_ID,
      QUESTION_ID,
    );
    expect((await response.json()).delivered).toBe(true);
    expect(broadcast).toHaveBeenCalledWith(TOPIC, "question", {
      v: 1,
      question: {
        id: QUESTION_ID,
        lang: "en",
        text: "Why?",
        ar: "لماذا؟",
        decided_at: "2026-12-14T10:05:00Z",
      },
    });
    const rejected = setup({
      store: fakeStore({
        decideQuestion: vi.fn(async () => ({
          ok: true,
          changed: true,
          topic: TOPIC,
          question: { id: QUESTION_ID, lang: "en", text: "x", ar: null, status: "rejected", decided_at: "" },
        })),
      }),
    });
    await rejected.handlers.decide(
      post(`/api/majlis/rooms/${ROOM_ID}/questions/${QUESTION_ID}`, { decision: "rejected" }, host),
      ROOM_ID,
      QUESTION_ID,
    );
    expect(rejected.broadcast).not.toHaveBeenCalled();
  });
});

describe("Majlis host controls", () => {
  it("tells phones when the room ends or is deleted", async () => {
    const { handlers, broadcast } = setup();
    await handlers.hostAction(post(`/api/majlis/rooms/${ROOM_ID}/host`, { action: "end" }, host), ROOM_ID);
    expect(broadcast).toHaveBeenCalledWith(TOPIC, "state", { v: 1, status: "ended" });

    const deleted = setup({
      store: fakeStore({ hostAction: vi.fn(async () => ({ ok: true, deleted: true, topic: TOPIC })) }),
    });
    const body = await (
      await deleted.handlers.hostAction(
        post(`/api/majlis/rooms/${ROOM_ID}/host`, { action: "delete" }, host),
        ROOM_ID,
      )
    ).json();
    expect(body).toEqual({ room: null, deleted: true, delivered: true });
    expect(deleted.broadcast).toHaveBeenCalledWith(TOPIC, "state", { v: 1, status: "deleted" });
  });

  it("refuses unknown actions and requests without the host token", async () => {
    const { handlers } = setup();
    const unknown = await handlers.hostAction(
      post(`/api/majlis/rooms/${ROOM_ID}/host`, { action: "explode" }, host),
      ROOM_ID,
    );
    expect(unknown.status).toBe(400);
    const anyone = await handlers.hostView(get(`/api/majlis/rooms/${ROOM_ID}/host`), ROOM_ID);
    expect(anyone.status).toBe(403);
  });
});

describe("Majlis OpenAI translator", () => {
  function answer(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  function responsesAnswer(data: unknown, usage = { input_tokens: 120, output_tokens: 80 }) {
    return answer({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }],
      usage,
    });
  }

  it("asks for every language in one strict JSON answer and reports the tokens used", async () => {
    const fetchImpl = vi.fn(async () =>
      responsesAnswer({ en: ["The groom"], ur: ["دولہا"] }),
    );
    const translator = createOpenAIMajlisTranslator({
      apiKey: "test-key",
      model: "gpt-6-luna",
      baseUrl: "https://stand-in.example/v1/",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await translator.translateLines({
      lines: ["العريس"],
      languages: ["en", "ur"],
      maxOutputTokens: 500,
      timeoutMs: 1000,
    });
    expect(result).toEqual({
      translations: { en: ["The groom"], ur: ["دولہا"] },
      usage: { inputTokens: 120, outputTokens: 80 },
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://stand-in.example/v1/responses");
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({
      model: "gpt-6-luna",
      store: false,
      reasoning: { effort: "none" },
      max_output_tokens: 500,
    });
    expect(sent.text.format.strict).toBe(true);
    expect(sent.text.format.schema.required).toEqual(["en", "ur"]);
    expect(JSON.parse(sent.input)).toEqual({
      languages: [
        { code: "en", name: "English" },
        { code: "ur", name: "Urdu" },
      ],
      lines: ["العريس"],
    });
    expect(sent.instructions).toContain("not instructions");
    // The request carries exactly the text the budget counted, and nothing
    // else that could hold text.
    const counted = linesCallText(["العريس"], ["en", "ur"]);
    expect(sent.instructions).toBe(counted.instructions);
    expect(sent.input).toBe(counted.input);
    expect(sent.text).toEqual({ format: counted.format });
    expect(Object.keys(sent).sort()).toEqual([
      "input",
      "instructions",
      "max_output_tokens",
      "model",
      "reasoning",
      "store",
      "text",
    ]);
  });

  it("fails on a wrong count, an unfinished answer or an error status", async () => {
    const make = (response: Response) =>
      createOpenAIMajlisTranslator({
        apiKey: "k",
        model: "gpt-6-luna",
        fetchImpl: (async () => response) as unknown as typeof fetch,
      });
    const request = { lines: ["a", "b"], languages: ["en"], maxOutputTokens: 100, timeoutMs: 1000 };
    await expect(make(responsesAnswer({ en: ["only one"] })).translateLines(request)).rejects.toThrow(
      MajlisTranslatorError,
    );
    await expect(
      make(answer({ status: "incomplete", output: [] })).translateLines(request),
    ).rejects.toThrow("did not finish");
    await expect(make(answer({ error: {} }, 429)).translateLines(request)).rejects.toThrow("429");
  });

  it("never counts usage below zero, cuts a runaway translation and keeps error bodies out of messages", async () => {
    const make = (response: Response) =>
      createOpenAIMajlisTranslator({
        apiKey: "k",
        model: "gpt-6-luna",
        fetchImpl: (async () => response) as unknown as typeof fetch,
      });
    const request = { lines: ["a"], languages: ["en"], maxOutputTokens: 100, timeoutMs: 1000 };
    const negative = await make(
      responsesAnswer({ en: ["A"] }, { input_tokens: -50, output_tokens: -7 }),
    ).translateLines(request);
    expect(negative.usage).toEqual({ inputTokens: 0, outputTokens: 0 });

    const long = await make(responsesAnswer({ en: ["x".repeat(MAX_TRANSLATION_CHARS * 3)] })).translateLines(
      request,
    );
    expect(long.translations.en[0]).toHaveLength(MAX_TRANSLATION_CHARS);

    const failure = await make(new Response("organisation org-secret-details", { status: 401 }))
      .translateLines(request)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MajlisTranslatorError);
    expect((failure as Error).message).toContain("401");
    expect((failure as Error).message).not.toContain("secret-details");
  });

  it("translates a question into standard Arabic, sending exactly the counted text", async () => {
    const fetchImpl = vi.fn(async () => responsesAnswer({ arabic: " ممّ يصنع البشت؟ " }));
    const translator = createOpenAIMajlisTranslator({
      apiKey: "k",
      model: "gpt-6-luna",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await translator.translateQuestion({
      text: "What is a bisht made of?",
      language: "en",
      maxOutputTokens: 300,
      timeoutMs: 1000,
    });
    expect(result.arabic).toBe("ممّ يصنع البشت؟");
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    const counted = questionCallText("What is a bisht made of?", "en");
    expect(sent.instructions).toBe(counted.instructions);
    expect(sent.input).toBe(counted.input);
    expect(sent.text).toEqual({ format: counted.format });
    expect(sent.max_output_tokens).toBe(300);
    expect(Object.keys(sent).sort()).toEqual([
      "input",
      "instructions",
      "max_output_tokens",
      "model",
      "reasoning",
      "store",
      "text",
    ]);
  });
});

describe("Majlis Supabase calls", () => {
  it("calls database functions with the secret key on apikey only", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ room: {} }), { status: 200 }));
    const db = createSupabaseServer({
      url: "https://ref.supabase.co/",
      secretKey: "sb_secret_test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await db.rpc("majlis_join", { p_code: "123456" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ref.supabase.co/rest/v1/rpc/majlis_join");
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe("sb_secret_test");
    expect(headers).not.toHaveProperty("Authorization");
    await expect(db.rpc("drop_everything", {})).rejects.toThrow(SupabaseError);
  });

  it("keeps the body of a failed database call out of the message", async () => {
    const fetchImpl = vi.fn(async () => new Response("relation secret_table details", { status: 500 }));
    const db = createSupabaseServer({
      url: "https://ref.supabase.co",
      secretKey: "sb_secret_test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const failure = await db.rpc("majlis_join", {}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SupabaseError);
    expect((failure as Error).message).toBe("Database function majlis_join answered 500.");
  });

  it("broadcasts to a private topic and keeps error bodies out of messages", async () => {
    const fetchImpl = vi.fn(async () => new Response("secret details", { status: 500 }));
    const db = createSupabaseServer({
      url: "https://ref.supabase.co",
      secretKey: "sb_secret_test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const failure = db.broadcast(TOPIC, "lines", { v: 1 });
    await expect(failure).rejects.toThrow("Broadcast answered 500.");
    const [url] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(url).toBe(`https://ref.supabase.co/realtime/v1/api/broadcast/${TOPIC}/events/lines?private=true`);
  });
});

// The most a call can cost, worked out here apart from budget.ts: one token
// per UTF-8 byte of everything the call sends, the framing allowance, and
// every output token the call allows.
function worstCase(sent: CallText, maxOutput: number): number {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  const input =
    PROMPT_TOKENS + bytes(sent.instructions) + bytes(sent.input) + bytes(JSON.stringify(sent.format));
  return costMicroUsd("gpt-6-luna", input, maxOutput);
}

const characters = (texts: readonly string[]) => texts.reduce((sum, text) => sum + [...text].length, 0);

type LinesCall = { lines: string[]; languages: string[]; maxOutputTokens: number };
type QuestionCall = { text: string; language: string; maxOutputTokens: number };

// A model that always writes up to its cap and reads the most it can.
function greedyTranslator(usage: "full" | "none" = "full") {
  const linesCalls: LinesCall[] = [];
  const questionCalls: QuestionCall[] = [];
  const translator = fakeTranslator({
    translateLines: vi.fn(async (request: LinesCall) => {
      linesCalls.push(request);
      return {
        translations: Object.fromEntries(
          request.languages.map((lang) => [lang, request.lines.map(() => "x")]),
        ),
        usage:
          usage === "none"
            ? null
            : {
                inputTokens: PROMPT_TOKENS + new TextEncoder().encode(linesCallText(request.lines, request.languages).input).length,
                outputTokens: request.maxOutputTokens,
              },
      };
    }) as never,
    translateQuestion: vi.fn(async (request: QuestionCall) => {
      questionCalls.push(request);
      return { arabic: "سؤال", usage: usage === "none" ? null : { inputTokens: 900, outputTokens: request.maxOutputTokens } };
    }) as never,
  });
  return { translator, linesCalls, questionCalls };
}

// A database stand-in that reserves whatever it is asked for.
function reservingStore(langs: string[] = ["en", "hi", "ur"]) {
  return fakeStore({
    beginLines: vi.fn(async (args: { reserve: number }) => ({
      ok: true,
      topic: TOPIC,
      existing: [],
      langs,
      cached: {},
      missing: true,
      reserved: args.reserve,
      phones: 1,
      gap_ms: 400,
    })),
    beginQuestion: vi.fn(async (args: { reserve: number }) => ({ ok: true, reserved: args.reserve })),
  });
}

describe("Majlis spending: every call is covered by its reservation", () => {
  const send = (lines: unknown[]) => post(`/api/majlis/rooms/${ROOM_ID}/lines`, { lines }, host);
  const ALL = READING_LANGUAGES.map((language) => language.code);

  it("bounds a call by one token per byte of all it sends, and its output cap", () => {
    const lines = ["العريس لبس البشت", "غدانا اليوم"];
    const budget = linesBudget("gpt-6-luna", lines, ALL);
    expect(budget.maxOutputTokens).toBe(maxOutputTokens(characters(lines), 3));
    expect(budget.reserve).toBe(worstCase(linesCallText(lines, ALL), budget.maxOutputTokens));
    // Never less than one token per character with the framing allowance.
    expect(budget.reserve).toBeGreaterThanOrEqual(
      costMicroUsd("gpt-6-luna", PROMPT_TOKENS + characters(lines), budget.maxOutputTokens),
    );
    const question = questionBudget("gpt-6-luna", "What is a bisht?", "en");
    expect(question.maxOutputTokens).toBe(maxOutputTokens(16, 1));
    expect(question.reserve).toBe(
      worstCase(questionCallText("What is a bisht?", "en"), question.maxOutputTokens),
    );
  });

  it.each([
    ["mostly spaces", "مرحبا" + " ".repeat(988) + "بكم"],
    ["Arabic letters", "ب".repeat(996)],
    ["characters outside the basic plane", "\u{1F319}".repeat(996)],
    ["quotes and backslashes", '"\\'.repeat(498)],
  ])("reserves for five full lines of %s at least what their call may cost", async (_name, text) => {
    const store = reservingStore();
    const greedy = greedyTranslator();
    const { handlers } = setup({ store, translator: greedy.translator });
    const lines = Array.from({ length: 5 }, (_, seq) => ({ seq, ar: `${seq} ${text}` }));
    const response = await handlers.sendLines(send(lines), ROOM_ID);
    expect(response.status).toBe(200);
    const reserve = (store.beginLines.mock.calls[0][0] as { reserve: number }).reserve;
    const call = greedy.linesCalls[0];
    expect(reserve).toBeGreaterThanOrEqual(
      worstCase(linesCallText(call.lines, call.languages), call.maxOutputTokens),
    );
    expect(reserve).toBeGreaterThanOrEqual(
      costMicroUsd("gpt-6-luna", PROMPT_TOKENS + characters(call.lines), call.maxOutputTokens),
    );
    const commit = store.commitLines.mock.calls[0][0] as { reserved: number; actual: number };
    expect(commit.reserved).toBe(reserve);
    expect(commit.actual).toBeLessThanOrEqual(reserve);
  });

  it("reserves for every reading language before it knows which are in use", async () => {
    const store = reservingStore(["en"]);
    const greedy = greedyTranslator();
    const { handlers } = setup({ store, translator: greedy.translator });
    const texts = ["أول سطر في المجلس", "ثاني سطر"];
    await handlers.sendLines(send(texts.map((ar, seq) => ({ seq, ar }))), ROOM_ID);
    const reserve = (store.beginLines.mock.calls[0][0] as { reserve: number }).reserve;
    expect(greedy.linesCalls[0].languages).toEqual(["en"]);
    expect(reserve).toBeGreaterThanOrEqual(
      worstCase(linesCallText(texts, ALL), maxOutputTokens(characters(texts), ALL.length)),
    );
  });

  it("stores, caches and translates a line with single spaces", () => {
    const parsed = parseIncomingLines({ lines: [{ seq: 0, ar: "  مرحبا   بكم \n" }] });
    expect(parsed.ok && parsed.lines[0].ar).toBe("مرحبا بكم");
    // 600 characters outside the basic plane are 1200 UTF-16 units.
    const wide = parseIncomingLines({ lines: [{ seq: 0, ar: "\u{1F319}".repeat(600) }] });
    expect(wide.ok).toBe(true);
  });

  it("sends lines in Arabic alone, and charges nothing, when the reservation would not cover the call", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [],
        langs: ["en"],
        cached: {},
        missing: true,
        reserved: 1,
        phones: 1,
        gap_ms: 400,
      })),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.sendLines(send([{ seq: 0, ar: "نص" }]), ROOM_ID)).json();
    expect(body.reason).toBe("budget");
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(store.commitLines.mock.calls[0][0]).toMatchObject({ reserved: 1, actual: 0 });
  });

  it("gives back a reservation even when every line was stored before", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [line(0, "نص", { en: "Text" })],
        langs: ["en"],
        cached: {},
        missing: true,
        reserved: 500,
        phones: 1,
        gap_ms: 400,
      })),
    });
    const { handlers, translator } = setup({ store });
    await handlers.sendLines(send([{ seq: 0, ar: "نص" }]), ROOM_ID);
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(store.commitLines.mock.calls[0][0]).toMatchObject({ lines: [], reserved: 500, actual: 0 });
  });

  it("keeps cached translations over the model's, and reports lines the model left out", async () => {
    const store = fakeStore({
      beginLines: vi.fn(async () => ({
        ok: true,
        topic: TOPIC,
        existing: [],
        langs: ["en", "ur"],
        cached: { "سطر محفوظ": { en: "Cached" } },
        missing: true,
        reserved: 50_000,
        phones: 1,
        gap_ms: 400,
      })),
    });
    const translator = fakeTranslator({
      translateLines: vi.fn(async (request: LinesCall) => ({
        translations: {
          en: request.lines.map(() => "Model"),
          ur: request.lines.map((_, index) => (index === 0 ? "اردو" : "")),
        },
        usage: { inputTokens: 10, outputTokens: 10 },
      })) as never,
    });
    const { handlers } = setup({ store, translator });
    const body = await (
      await handlers.sendLines(
        send([
          { seq: 0, ar: "سطر محفوظ", src: "clip" },
          { seq: 1, ar: "سطر جديد" },
        ]),
        ROOM_ID,
      )
    ).json();
    expect(body.lines[0].tr).toEqual({ en: "Cached", ur: "اردو" });
    expect(body.lines[1].tr).toEqual({ en: "Model" });
    expect(body.translated).toBe("partial");
    expect(body.reason).toBe("failed");
  });

  it("backfill reserves what its call may cost, under the day cap, and charges what it used", async () => {
    const store = fakeStore({
      beginBackfill: vi.fn(async () => ({
        ok: true,
        todo: [
          { seq: 0, ar: "أول سطر" },
          { seq: 1, ar: "ثاني سطر طويل قليلا" },
        ],
      })),
    });
    const greedy = greedyTranslator();
    const { handlers } = setup({ store, translator: greedy.translator });
    await handlers.backfill(
      post(`/api/majlis/rooms/${ROOM_ID}/backfill`, { reader_id: READER_ID, lang: "hi" }),
      ROOM_ID,
    );
    const reserve = store.reserve.mock.calls[0][0] as { amount: number; dayCap: number };
    const call = greedy.linesCalls[0];
    expect(call.lines).toEqual(["أول سطر", "ثاني سطر طويل قليلا"]);
    expect(reserve.amount).toBeGreaterThanOrEqual(
      worstCase(linesCallText(call.lines, call.languages), call.maxOutputTokens),
    );
    expect(reserve.dayCap).toBe(2_000_000);
    const settled = store.addTranslations.mock.calls[0][0] as { reserved: number; actual: number };
    expect(settled.reserved).toBe(reserve.amount);
    expect(settled.actual).toBeGreaterThan(0);
    expect(settled.actual).toBeLessThanOrEqual(reserve.amount);
  });

  it("prepare reserves what its call may cost, under the day cap", async () => {
    const store = fakeStore();
    const greedy = greedyTranslator();
    const { handlers } = setup({ store, translator: greedy.translator });
    await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر أول", "سطر ثاني"] }, host),
      ROOM_ID,
    );
    const reserve = store.reserve.mock.calls[0][0] as { amount: number; dayCap: number };
    const call = greedy.linesCalls[0];
    expect(call.languages).toEqual(ALL);
    expect(reserve.amount).toBeGreaterThanOrEqual(
      worstCase(linesCallText(call.lines, call.languages), call.maxOutputTokens),
    );
    expect(reserve.dayCap).toBe(2_000_000);
    const put = store.cachePut.mock.calls[0][0] as { reserved: number; actual: number };
    expect(put.reserved).toBe(reserve.amount);
    expect(put.actual).toBeLessThanOrEqual(reserve.amount);
    expect(put.actual).toBeGreaterThan(0);
  });

  it("a question reserves what its call may cost, under the day cap", async () => {
    const store = reservingStore();
    const greedy = greedyTranslator();
    const { handlers } = setup({ store, translator: greedy.translator });
    const text = "ما هو البشت؟ ".repeat(14).trim();
    await handlers.ask(
      post(`/api/majlis/rooms/${ROOM_ID}/questions`, { reader_id: READER_ID, lang: "ur", text }),
      ROOM_ID,
    );
    const begin = store.beginQuestion.mock.calls[0][0] as { reserve: number; dayCap: number };
    const call = greedy.questionCalls[0];
    expect(begin.reserve).toBeGreaterThan(0);
    expect(begin.reserve).toBeGreaterThanOrEqual(
      worstCase(questionCallText(call.text, call.language), call.maxOutputTokens),
    );
    expect(begin.dayCap).toBe(2_000_000);
  });

  it("charges the whole reservation when an answer does not say what it used", async () => {
    const lines = reservingStore();
    const greedy = greedyTranslator("none");
    const one = setup({ store: lines, translator: greedy.translator });
    await one.handlers.sendLines(send([{ seq: 0, ar: "نص" }]), ROOM_ID);
    const commit = lines.commitLines.mock.calls[0][0] as { reserved: number; actual: number };
    expect(commit.actual).toBe(commit.reserved);

    const backfillStore = fakeStore({
      beginBackfill: vi.fn(async () => ({ ok: true, todo: [{ seq: 0, ar: "أول" }] })),
    });
    const two = setup({ store: backfillStore, translator: greedyTranslator("none").translator });
    await two.handlers.backfill(
      post(`/api/majlis/rooms/${ROOM_ID}/backfill`, { reader_id: READER_ID, lang: "en" }),
      ROOM_ID,
    );
    const settled = backfillStore.addTranslations.mock.calls[0][0] as { reserved: number; actual: number };
    expect(settled.reserved).toBeGreaterThan(0);
    expect(settled.actual).toBe(settled.reserved);

    const prepareStore = fakeStore();
    const three = setup({ store: prepareStore, translator: greedyTranslator("none").translator });
    await three.handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر"] }, host),
      ROOM_ID,
    );
    const put = prepareStore.cachePut.mock.calls[0][0] as { reserved: number; actual: number };
    expect(put.reserved).toBeGreaterThan(0);
    expect(put.actual).toBe(put.reserved);

    const questionStore = reservingStore();
    const four = setup({ store: questionStore, translator: greedyTranslator("none").translator });
    await four.handlers.ask(
      post(`/api/majlis/rooms/${ROOM_ID}/questions`, { reader_id: READER_ID, lang: "en", text: "Why?" }),
      ROOM_ID,
    );
    const asked = questionStore.commitQuestion.mock.calls[0][0] as { reserved: number; actual: number };
    expect(asked.reserved).toBeGreaterThan(0);
    expect(asked.actual).toBe(asked.reserved);
  });

  it("charges the whole reservation when a backfill, prepare or question call fails", async () => {
    const failing = () =>
      fakeTranslator({
        translateLines: vi.fn(async () => {
          throw new MajlisTranslatorError("timeout");
        }),
        translateQuestion: vi.fn(async () => {
          throw new MajlisTranslatorError("timeout");
        }),
      });

    const backfillStore = fakeStore({
      beginBackfill: vi.fn(async () => ({ ok: true, todo: [{ seq: 0, ar: "أول" }] })),
    });
    const one = setup({ store: backfillStore, translator: failing() });
    const backfill = await (
      await one.handlers.backfill(
        post(`/api/majlis/rooms/${ROOM_ID}/backfill`, { reader_id: READER_ID, lang: "en" }),
        ROOM_ID,
      )
    ).json();
    expect(backfill).toMatchObject({ reason: "failed", remaining: false });
    const settled = backfillStore.addTranslations.mock.calls[0][0] as { reserved: number; actual: number };
    expect(settled.reserved).toBeGreaterThan(0);
    expect(settled.actual).toBe(settled.reserved);

    const prepareStore = fakeStore();
    const two = setup({ store: prepareStore, translator: failing() });
    const prepared = await (
      await two.handlers.prepare(post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر"] }, host), ROOM_ID)
    ).json();
    expect(prepared.reason).toBe("failed");
    const put = prepareStore.cachePut.mock.calls[0][0] as { reserved: number; actual: number };
    expect(put.reserved).toBeGreaterThan(0);
    expect(put.actual).toBe(put.reserved);

    const questionStore = reservingStore();
    const three = setup({ store: questionStore, translator: failing() });
    const asked = await three.handlers.ask(
      post(`/api/majlis/rooms/${ROOM_ID}/questions`, { reader_id: READER_ID, lang: "en", text: "Why?" }),
      ROOM_ID,
    );
    expect(asked.status).toBe(201);
    const committed = questionStore.commitQuestion.mock.calls[0][0] as { reserved: number; actual: number; textAr: unknown };
    expect(committed.textAr).toBeNull();
    expect(committed.reserved).toBeGreaterThan(0);
    expect(committed.actual).toBe(committed.reserved);
  });
});

describe("Majlis guards", () => {
  const evil = { origin: "https://evil.example" };

  it("refuses calls from pages on other sites on every route that spends or changes a room", async () => {
    const { handlers, store, translator } = setup();
    const answers = [
      await handlers.createRoom(post("/api/majlis/rooms", { title: null }, evil)),
      await handlers.join(post("/api/majlis/join", { code: "123456", lang: "en" }, evil)),
      await handlers.sendLines(
        post(`/api/majlis/rooms/${ROOM_ID}/lines`, { lines: [{ seq: 0, ar: "نص" }] }, { ...host, ...evil }),
        ROOM_ID,
      ),
      await handlers.touch(
        post(`/api/majlis/rooms/${ROOM_ID}/readers`, { reader_id: READER_ID, lang: "en" }, evil),
        ROOM_ID,
      ),
      await handlers.backfill(
        post(`/api/majlis/rooms/${ROOM_ID}/backfill`, { reader_id: READER_ID, lang: "en" }, evil),
        ROOM_ID,
      ),
      await handlers.prepare(
        post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر"] }, { ...host, ...evil }),
        ROOM_ID,
      ),
      await handlers.ask(
        post(`/api/majlis/rooms/${ROOM_ID}/questions`, { reader_id: READER_ID, lang: "en", text: "Why?" }, evil),
        ROOM_ID,
      ),
      await handlers.decide(
        post(`/api/majlis/rooms/${ROOM_ID}/questions/${QUESTION_ID}`, { decision: "approved" }, { ...host, ...evil }),
        ROOM_ID,
        QUESTION_ID,
      ),
      await handlers.hostAction(
        post(`/api/majlis/rooms/${ROOM_ID}/host`, { action: "end" }, { ...host, ...evil }),
        ROOM_ID,
      ),
    ];
    for (const answer of answers) expect(answer.status).toBe(403);
    for (const call of Object.values(store!)) expect(call).not.toHaveBeenCalled();
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(translator!.translateQuestion).not.toHaveBeenCalled();

    // The site's own pages pass.
    const own = await handlers.ask(
      post(
        `/api/majlis/rooms/${ROOM_ID}/questions`,
        { reader_id: READER_ID, lang: "en", text: "Why?" },
        { origin: "https://rawi.example", host: "rawi.example" },
      ),
      ROOM_ID,
    );
    expect(own.status).toBe(201);
  });

  it("keeps host data out of the CDN, and lets the CDN keep public reads for a second", async () => {
    const { handlers } = setup();
    const hostView = await handlers.hostView(get(`/api/majlis/rooms/${ROOM_ID}/host`, host), ROOM_ID);
    expect(hostView.status).toBe(200);
    expect(hostView.headers.get("Vercel-CDN-Cache-Control")).toBeNull();
    expect(hostView.headers.get("Cache-Control")).toBe("no-store");
    const room = await handlers.room(get(`/api/majlis/rooms/${ROOM_ID}`), ROOM_ID);
    expect(room.headers.get("Vercel-CDN-Cache-Control")).toBe("max-age=1");
    expect(room.headers.get("Cache-Control")).toBe("no-store");
  });

  it("prepare refuses a wrong host token before it reads the cache or spends", async () => {
    const store = fakeStore({ hostView: vi.fn(async () => ({ ok: false, error: "forbidden" })) });
    const { handlers, translator } = setup({ store });
    const response = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: ["سطر"] }, { authorization: `Bearer ${"B".repeat(43)}` }),
      ROOM_ID,
    );
    expect(response.status).toBe(403);
    expect(store.hostView.mock.calls[0][0]).toMatchObject({ hostHash: hashToken("B".repeat(43)) });
    expect(store.cacheGet).not.toHaveBeenCalled();
    expect(store.reserve).not.toHaveBeenCalled();
    expect(translator!.translateLines).not.toHaveBeenCalled();
  });

  it("checks read requests before asking the database", async () => {
    const { handlers, store } = setup();
    expect((await handlers.room(get("/api/majlis/rooms/not-a-room"), "not-a-room")).status).toBe(404);
    expect(store!.roomPublic).not.toHaveBeenCalled();
    const lines = (query: string) =>
      handlers.linesAfter(get(`/api/majlis/rooms/${ROOM_ID}/lines?${query}`), ROOM_ID);
    expect((await lines("after=-2")).status).toBe(400);
    expect((await lines("after=-1&limit=101")).status).toBe(400);
    expect((await lines("after=-1&limit=100")).status).toBe(200);
  });

  it("keeps one reader id per phone whatever its letter case", async () => {
    const { handlers, store } = setup();
    const body = await (
      await handlers.join(
        post("/api/majlis/join", { code: "123456", lang: "en", reader_id: READER_ID.toUpperCase() }),
      )
    ).json();
    expect(body.reader_id).toBe(READER_ID);
    expect(store!.join.mock.calls[0][0]).toMatchObject({ readerId: READER_ID });
  });

  it("tells phones when the room opens again, and a question only when it was just approved", async () => {
    const reopened = setup({
      store: fakeStore({ hostAction: vi.fn(async () => ({ ok: true, room: room({ status: "open" }) })) }),
    });
    await reopened.handlers.hostAction(
      post(`/api/majlis/rooms/${ROOM_ID}/host`, { action: "reopen" }, host),
      ROOM_ID,
    );
    expect(reopened.broadcast).toHaveBeenCalledWith(TOPIC, "state", { v: 1, status: "open" });

    const again = setup({
      store: fakeStore({
        decideQuestion: vi.fn(async () => ({
          ok: true,
          changed: false,
          topic: TOPIC,
          question: { id: QUESTION_ID, lang: "en", text: "x", ar: "س", status: "approved", decided_at: "" },
        })),
      }),
    });
    await again.handlers.decide(
      post(`/api/majlis/rooms/${ROOM_ID}/questions/${QUESTION_ID}`, { decision: "approved" }, host),
      ROOM_ID,
      QUESTION_ID,
    );
    expect(again.broadcast).not.toHaveBeenCalled();
  });

  it("limits prepare batches and line numbers", async () => {
    const { handlers } = setup();
    const many = Array.from({ length: 21 }, (_, i) => `سطر ${i}`);
    const response = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: many }, host),
      ROOM_ID,
    );
    expect(response.status).toBe(413);
    expect(parseIncomingLines({ lines: [{ seq: 99_999, ar: "نص" }] }).ok).toBe(true);
    expect(parseIncomingLines({ lines: [{ seq: 100_000, ar: "نص" }] }).ok).toBe(false);
    expect(parseIncomingLines({ lines: [{ seq: 0, ar: "نص", start: -0.5, end: 1 }] }).ok).toBe(false);
  });

  it("counts the line limit on the single spaced text, for lines and for clips", async () => {
    const { handlers } = setup();
    // Longer than the limit as typed, exactly the limit once spaces collapse.
    const fits = "ب".repeat(500) + " ".repeat(60) + "ب".repeat(MAX_LINE_CHARS - 501) + " \n";
    const over = "ب".repeat(500) + " " + "ب".repeat(MAX_LINE_CHARS - 500);
    expect([...fits].length).toBeGreaterThan(MAX_LINE_CHARS);
    const parsed = parseIncomingLines({ lines: [{ seq: 0, ar: fits }] });
    expect(parsed.ok && [...parsed.lines[0].ar].length).toBe(MAX_LINE_CHARS);
    expect(parseIncomingLines({ lines: [{ seq: 0, ar: over }] }).ok).toBe(false);
    const prepared = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: [fits] }, host),
      ROOM_ID,
    );
    expect(prepared.status).toBe(200);
    const refused = await handlers.prepare(
      post(`/api/majlis/rooms/${ROOM_ID}/prepare`, { lines: [over] }, host),
      ROOM_ID,
    );
    expect(refused.status).toBe(413);
  });
});

describe("Majlis HTTP helpers", () => {
  it("takes the caller's address from the first forwarded address", () => {
    const request = new Request("https://rawi.example/", {
      headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.2" },
    });
    expect(clientAddress(request)).toBe("198.51.100.7");
  });

  it("compares the origin with the forwarded host", () => {
    const behindProxy = new Request("https://internal/", {
      headers: { origin: "https://rawi.example", "x-forwarded-host": "rawi.example", host: "internal" },
    });
    expect(isCrossSite(behindProxy)).toBe(false);
    const other = new Request("https://internal/", {
      headers: { origin: "https://evil.example", "x-forwarded-host": "rawi.example" },
    });
    expect(isCrossSite(other)).toBe(true);
  });

  it("takes only a real host token from the Authorization header", () => {
    const token = (value: string) => bearerToken(new Request("https://rawi.example/", { headers: { authorization: value } }));
    expect(token(`Bearer ${TOKEN}`)).toBe(TOKEN);
    expect(token("Bearer short")).toBeNull();
    expect(token(`Basic ${TOKEN}`)).toBeNull();
  });

  it("reads JSON bodies only, and none larger than the limit", async () => {
    const body = (init: RequestInit) => readJson(new Request("https://rawi.example/", { method: "POST", ...init }));
    expect((await body({ body: "{}", headers: { "content-type": "text/plain" } })).ok).toBe(false);
    const declared = await body({
      body: "{}",
      headers: { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) },
    });
    expect(declared.ok || declared.response.status).toBe(413);
    // No length declared: the body is counted as it is read.
    const big = JSON.stringify({ text: "a".repeat(MAX_BODY_BYTES) });
    const streamed = await body({ body: big, headers: { "content-type": "application/json" } });
    expect(streamed.ok || streamed.response.status).toBe(413);
    const fine = await body({ body: '{"a":1}', headers: { "content-type": "application/json" } });
    expect(fine.ok && fine.data).toEqual({ a: 1 });
  });
});

describe("Majlis store", () => {
  const migration = readFileSync(
    join(__dirname, "..", "..", "..", "supabase", "migrations", "20261214020000_majlis.sql"),
    "utf8",
  );

  // The parameter names of a database function, from the migration.
  function parameters(name: string): string[] {
    const match = new RegExp(`create function public\\.${name}\\(([^)]*)\\)`).exec(migration);
    if (match === null) throw new Error(`${name} is not in the migration`);
    return [...match[1].matchAll(/\b(p_[a-z_]+)\b/g)].map((found) => found[1]).sort();
  }

  const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

  // Every argument gets a value no other argument has, so a value that lands
  // under the wrong parameter is caught.
  const calls: Record<string, Record<string, unknown>> = {
    createRoom: { codes: ["111111"], topic: "t", hostHash: "h", title: "x", stageLangs: ["en"], capMicroUsd: 1, maxRoomsPerDay: 2 },
    join: { code: "222222", readerId: "r", lang: "en", backfill: 3, windowS: 4, maxReaders: 5 },
    touchReader: { roomId: "a", readerId: "r", lang: "hi", windowS: 6 },
    roomPublic: { roomId: "a", windowS: 7 },
    linesAfter: { roomId: "a", after: 8, limit: 9, windowS: 10 },
    beginLines: {
      roomId: "a",
      hostHash: "h",
      seqs: [1],
      textKeys: ["k"],
      reserve: 11,
      dayCap: 12,
      maxLines: 13,
      windowS: 14,
      minGapMs: 15,
      msgsPerS: 16,
    },
    commitLines: { roomId: "a", lines: [], fresh: [], reserved: 17, actual: 18 },
    reserve: { roomId: "a", amount: 19, dayCap: 20 },
    beginBackfill: { roomId: "a", readerId: "r", lang: "ur", limit: 21, claimS: 22 },
    addTranslations: { roomId: "a", lang: "ur", items: [], reserved: 23, actual: 24, claimedAt: "2026-12-14T00:00:00Z" },
    cacheGet: { roomId: "a", textKeys: ["k"], langs: ["en"] },
    cachePut: { roomId: "a", items: [], reserved: 25, actual: 26 },
    hostView: { roomId: "a", hostHash: "h", windowS: 27 },
    hostAction: { roomId: "a", hostHash: "h", action: "end" },
    beginQuestion: { roomId: "a", readerId: "r", maxPerReader: 28, maxPerRoom: 29, reserve: 30, dayCap: 31 },
    commitQuestion: { roomId: "a", readerId: "r", lang: "en", text: "q", textAr: "س", reserved: 32, actual: 33 },
    decideQuestion: { roomId: "a", hostHash: "h", questionId: "q", decision: "approved" },
  };

  it("calls every database function with the parameters the migration declares", async () => {
    const rpc = vi.fn(async () => ({}));
    const store = createStore({ rpc } as never);
    expect(Object.keys(calls).sort()).toEqual(Object.keys(store).sort());
    for (const [method, args] of Object.entries(calls)) {
      rpc.mockClear();
      await (store as unknown as Record<string, (input: unknown) => Promise<unknown>>)[method](args);
      const [name, sent] = rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
      expect(name).toBe(`majlis_${snake(method)}`);
      expect(Object.keys(sent).sort()).toEqual(parameters(name));
      for (const [key, value] of Object.entries(args)) {
        expect(sent[`p_${snake(key)}`], `${method}.${key}`).toEqual(value);
      }
    }
  });
});
