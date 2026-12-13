import { describe, expect, it, vi, type Mock } from "vitest";
import { costMicroUsd, maxOutputTokens, reserveMicroUsd } from "@/lib/majlis/cost";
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
  BACKFILL_LINES,
  MAX_LINES_PER_REQUEST,
  MAX_QUESTION_CHARS,
  ROOMS_PER_ADDRESS,
} from "@/lib/majlis/limits";
import {
  createOpenAIMajlisTranslator,
  MajlisTranslatorError,
  type MajlisTranslator,
} from "@/lib/majlis/openai";
import { capFromEnv } from "@/lib/majlis/server";
import type { MajlisStore } from "@/lib/majlis/store";
import { createSupabaseServer, SupabaseError } from "@/lib/majlis/supabase";
import type { MajlisLine, MajlisRoom } from "@/lib/majlis/types";
import { FixedWindowLimiter } from "@/lib/translate/rateLimit";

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

  it("prices calls with a margin and reserves the most a call can cost", () => {
    // gpt-6-luna: 0.10 USD in and 0.50 USD out per million tokens, plus 10 percent.
    expect(costMicroUsd("gpt-6-luna", 1000, 1000)).toBe(Math.ceil((100 + 500) * 1.1));
    expect(costMicroUsd("unknown-model", 1000, 0)).toBeGreaterThan(costMicroUsd("gpt-6-luna", 1000, 0));
    const reserve = reserveMicroUsd("gpt-6-luna", 200, maxOutputTokens(200, 3));
    expect(reserve).toBeGreaterThanOrEqual(costMicroUsd("gpt-6-luna", 600, maxOutputTokens(200, 3)));
    expect(maxOutputTokens(100_000, 3)).toBe(16_000);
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
    }
    const blocked = await handlers.join(post("/api/majlis/join", { code: "000000", lang: "en" }));
    expect(blocked.status).toBe(429);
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
    });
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

  it("ends the claim when the budget is spent", async () => {
    const store = fakeStore({
      beginBackfill: vi.fn(async () => ({ ok: true, todo: [{ seq: 0, ar: "أول" }] })),
      reserve: vi.fn(async () => false),
    });
    const { handlers, translator } = setup({ store });
    const body = await (await handlers.backfill(ask("hi"), ROOM_ID)).json();
    expect(body.reason).toBe("budget");
    expect(translator!.translateLines).not.toHaveBeenCalled();
    expect(store.addTranslations).toHaveBeenCalledWith(
      expect.objectContaining({ items: [], reserved: 0, actual: 0 }),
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
    const put = store.cachePut.mock.calls[0][0] as { items: { text_key: string; pinned: boolean }[] };
    expect(put.items).toHaveLength(3);
    expect(put.items.every((item) => item.text_key === "سطر ثاني" && item.pinned === false)).toBe(true);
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

  it("translates a question into standard Arabic", async () => {
    const translator = createOpenAIMajlisTranslator({
      apiKey: "k",
      model: "gpt-6-luna",
      fetchImpl: (async () => responsesAnswer({ arabic: " ممّ يصنع البشت؟ " })) as unknown as typeof fetch,
    });
    const result = await translator.translateQuestion({
      text: "What is a bisht made of?",
      language: "en",
      maxOutputTokens: 300,
      timeoutMs: 1000,
    });
    expect(result.arabic).toBe("ممّ يصنع البشت؟");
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
