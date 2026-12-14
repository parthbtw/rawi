import { findTermSpans } from "@/lib/glossary/match";
import { linesBudget, questionBudget } from "@/lib/majlis/budget";
import { costMicroUsd } from "@/lib/majlis/cost";
import {
  bearerToken,
  clientAddress,
  errorResponse,
  isCrossSite,
  isRecord,
  json,
  readJson,
} from "@/lib/majlis/http";
import {
  candidateCodes,
  hashToken,
  isRoomCode,
  isUuid,
  newHostToken,
  newReaderId,
  newTopic,
} from "@/lib/majlis/ids";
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
  CODE_CANDIDATES,
  JOIN_BACKFILL_LINES,
  LINE_TRANSLATE_TIMEOUT_MS,
  MAX_LINE_CHARS,
  MAX_LINES_PER_REQUEST,
  MAX_LINES_PER_ROOM,
  MAX_QUESTION_CHARS,
  MAX_READERS_PER_ROOM,
  MAX_ROOMS_PER_DAY,
  MAX_SEQ,
  MAX_TITLE_CHARS,
  MIN_GAP_MS,
  PAGE_LINES,
  PREPARE_BATCH_LINES,
  QUESTIONS_PER_READER,
  QUESTIONS_PER_ROOM,
  READER_WINDOW_S,
  TARGET_DELIVERIES_PER_S,
} from "@/lib/majlis/limits";
import type { MajlisTranslator, TokenUsage } from "@/lib/majlis/openai";
import type {
  CacheItem,
  FreshTranslation,
  MajlisStore,
  NewLine,
  StoreFailure,
} from "@/lib/majlis/store";
import { SupabaseError } from "@/lib/majlis/supabase";
import {
  EVENT_LINES,
  EVENT_QUESTION,
  EVENT_STATE,
  type AskResponse,
  type BackfillResponse,
  type CreateRoomResponse,
  type DecideResponse,
  type HostAction,
  type HostActionResponse,
  type HostViewResponse,
  type JoinResponse,
  type LinesAfterResponse,
  type LinesEvent,
  type MajlisErrorCode,
  type MajlisLine,
  type MajlisRealtime,
  type PrepareResponse,
  type QuestionEvent,
  type RoomResponse,
  type SendLinesResponse,
  type StateEvent,
  type TranslateShortfall,
} from "@/lib/majlis/types";
import type { FixedWindowLimiter } from "@/lib/translate/rateLimit";

// The logic of the Majlis routes under /api/majlis, with everything they
// depend on passed in, so tests run them against a stand-in database, a
// stand-in for OpenAI and a clock they control. README.md in this folder
// describes every route.

export type MajlisLimiters = {
  // Rooms started per address.
  rooms: FixedWindowLimiter;
  // Wrong join codes per address.
  wrongCodes: FixedWindowLimiter;
  // Phone requests per address: join, heartbeat, backfill, questions.
  readers: FixedWindowLimiter;
  // Reads of a room and its lines per address.
  reads: FixedWindowLimiter;
  // Requests with a host token per address.
  hosts: FixedWindowLimiter;
};

export type MajlisDeps = {
  // Null when the database is not configured on this server.
  store: MajlisStore | null;
  broadcast: (topic: string, event: string, payload: unknown) => Promise<void>;
  // Null when no OpenAI key is configured. Lines then go out in Arabic only.
  translator: MajlisTranslator | null;
  realtime: MajlisRealtime;
  roomCapMicroUsd: number;
  dayCapMicroUsd: number;
  limiters: MajlisLimiters;
  now: () => number;
  log?: (message: string) => void;
};

type Store = MajlisStore;

// Phones may cache reads on Vercel's CDN for one second, so a hall of
// phones polling together costs about one database read a second. Browsers
// keep nothing.
const CDN_ONE_SECOND = { "Vercel-CDN-Cache-Control": "max-age=1" } as const;

const FAILURES: Record<string, [number, MajlisErrorCode, string]> = {
  not_found: [404, "room_not_found", "This room has ended or does not exist."],
  forbidden: [403, "forbidden", "Only the host of this room can do that."],
  ended: [409, "ended", "The host has ended this room."],
  line_limit: [409, "line_limit", "This room has reached the most lines it can hold."],
  too_soon: [429, "too_soon", "Lines are coming fast. Send this one again in a moment."],
  room_full: [409, "room_full", "This room is full."],
  not_joined: [409, "not_joined", "Join the room first."],
  reader_limit: [429, "reader_limit", "This phone has sent the most questions it can."],
  room_limit: [429, "room_limit", "This room has taken all the questions it can."],
  too_many_rooms: [429, "too_many_rooms", "No more rooms can start today. Try again tomorrow."],
  no_free_code: [503, "majlis_unavailable", "No room code is free right now. Try again."],
  question_not_found: [404, "not_found", "That question is not in this room."],
};

function failure(result: StoreFailure): Response {
  const known = FAILURES[result.error];
  if (known === undefined) {
    return errorResponse(500, "server_error", "Something went wrong. Try again.");
  }
  return errorResponse(known[0], known[1], known[2], result.retryAfterMs);
}

function invalid(message: string): Response {
  return errorResponse(400, "invalid_request", message);
}

function roomNotFound(): Response {
  return errorResponse(404, "room_not_found", "This room has ended or does not exist.");
}

// Arabic text as the cache keys it: trimmed, with single spaces.
export function textKey(text: string): string {
  return text.trim().replace(/\s+/gu, " ");
}

// Characters as the database counts them (code points).
function charCount(text: string): number {
  return [...text].length;
}

function termsOf(text: string): string[] {
  return [...new Set(findTermSpans(text).map((span) => span.termId))];
}

// Whether every line has every language.
export function coverage(
  lines: { tr: Record<string, string> }[],
  langs: string[],
): "all" | "partial" | "none" {
  let have = 0;
  let total = 0;
  for (const line of lines) {
    for (const lang of langs) {
      total += 1;
      if (line.tr[lang]) have += 1;
    }
  }
  if (have === total) return "all";
  return have === 0 ? "none" : "partial";
}

type IncomingLine = {
  seq: number;
  ar: string;
  src: "mic" | "clip";
  start: number | null;
  end: number | null;
};

function parseSeconds(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 86_400) {
    return undefined;
  }
  return Math.round(value * 1000) / 1000;
}

export function parseIncomingLines(
  data: unknown,
): { ok: true; lines: IncomingLine[] } | { ok: false; response: Response } {
  const bad = (message: string) => ({ ok: false as const, response: invalid(message) });
  if (!isRecord(data) || !Array.isArray(data.lines)) {
    return bad("The body must have a lines array.");
  }
  if (data.lines.length === 0) return bad("Send at least one line.");
  if (data.lines.length > MAX_LINES_PER_REQUEST) {
    return {
      ok: false,
      response: errorResponse(
        413,
        "request_too_large",
        `Send at most ${MAX_LINES_PER_REQUEST} lines in one request.`,
      ),
    };
  }
  const lines: IncomingLine[] = [];
  const seen = new Set<number>();
  for (const item of data.lines) {
    if (!isRecord(item)) return bad("Every line must be an object.");
    const { seq, ar, src, start, end } = item;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq > MAX_SEQ) {
      return bad(`Every line needs a whole number seq from 0 to ${MAX_SEQ}.`);
    }
    if (seen.has(seq)) return bad("Every line needs its own seq.");
    if (typeof ar !== "string" || ar.trim() === "") return bad("Every line needs Arabic text.");
    // Stored, cached and sent for translation as one text: trimmed, with
    // single spaces.
    const text = textKey(ar);
    if (charCount(text) > MAX_LINE_CHARS) {
      return {
        ok: false,
        response: errorResponse(
          413,
          "request_too_large",
          `A line can have at most ${MAX_LINE_CHARS} characters.`,
        ),
      };
    }
    if (src !== undefined && src !== "mic" && src !== "clip") {
      return bad('src must be "mic" or "clip".');
    }
    const startS = parseSeconds(start);
    const endS = parseSeconds(end);
    if (startS === undefined || endS === undefined) {
      return bad("start and end must be seconds from 0, or null.");
    }
    seen.add(seq);
    lines.push({ seq, ar: text, src: src ?? "mic", start: startS, end: endS });
  }
  return { ok: true, lines };
}

export function createMajlisHandlers(deps: MajlisDeps) {
  const model = deps.translator?.model ?? "";

  function cost(usage: TokenUsage | null, reserved: number): number {
    if (usage === null) return reserved;
    return costMicroUsd(model, usage.inputTokens, usage.outputTokens);
  }

  async function deliver(topic: string, event: string, payload: unknown): Promise<boolean> {
    try {
      await deps.broadcast(topic, event, payload);
      return true;
    } catch (error) {
      deps.log?.(`majlis broadcast: ${error instanceof Error ? error.message : "unknown error"}`);
      return false;
    }
  }

  // Wraps a handler: no database means 503, and a database that does not
  // answer means 503 with a message the page can show.
  function guarded<A extends unknown[]>(
    handler: (store: Store, request: Request, ...args: A) => Promise<Response>,
  ) {
    return async (request: Request, ...args: A): Promise<Response> => {
      if (deps.store === null) {
        return errorResponse(
          503,
          "majlis_unavailable",
          "Majlis rooms are not set up on this server.",
        );
      }
      try {
        return await handler(deps.store, request, ...args);
      } catch (error) {
        deps.log?.(`majlis: ${error instanceof Error ? error.message : "unknown error"}`);
        if (error instanceof SupabaseError) {
          return errorResponse(503, "storage_failed", "The room store did not answer. Try again.");
        }
        return errorResponse(500, "server_error", "Something went wrong. Try again.");
      }
    };
  }

  // Counts one request against a limiter, or answers 429.
  function limit(limiter: FixedWindowLimiter, request: Request): Response | null {
    const key = clientAddress(request);
    const now = deps.now();
    const check = limiter.peek(key, now);
    if (!check.allowed) {
      return errorResponse(
        429,
        "rate_limited",
        "Too many requests from this network. Try again in a moment.",
        check.retryAfterSeconds * 1000,
      );
    }
    limiter.hit(key, now);
    return null;
  }

  function crossSite(request: Request): Response | null {
    return isCrossSite(request)
      ? errorResponse(403, "forbidden", "This route only serves its own pages.")
      : null;
  }

  function hostHash(request: Request): string | null {
    const token = bearerToken(request);
    return token === null ? null : hashToken(token);
  }

  function noToken(): Response {
    return errorResponse(403, "forbidden", "Only the host of this room can do that.");
  }

  // POST /api/majlis/rooms
  const createRoom = guarded(async (store, request) => {
    const refused = crossSite(request) ?? limit(deps.limiters.rooms, request);
    if (refused) return refused;
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const data = isRecord(body.data) ? body.data : {};

    let title: string | null = null;
    if (data.title !== undefined && data.title !== null) {
      if (typeof data.title !== "string") return invalid("title must be text.");
      const trimmed = data.title.trim();
      if (charCount(trimmed) > MAX_TITLE_CHARS) {
        return invalid(`A title can have at most ${MAX_TITLE_CHARS} characters.`);
      }
      title = trimmed === "" ? null : trimmed;
    }

    // Languages translated for the stage even when no phone reads them.
    let stageLangs = ["en"];
    if (data.stage_langs !== undefined) {
      if (
        !Array.isArray(data.stage_langs) ||
        !data.stage_langs.every((code) => isTranslationLanguage(code))
      ) {
        return invalid(
          `stage_langs must list codes from: ${READING_LANGUAGES.map((l) => l.code).join(", ")}.`,
        );
      }
      stageLangs = translationLanguages(data.stage_langs as string[]);
    }

    const hostToken = newHostToken();
    const result = await store.createRoom({
      codes: candidateCodes(CODE_CANDIDATES),
      topic: newTopic(),
      hostHash: hashToken(hostToken),
      title,
      stageLangs,
      capMicroUsd: deps.roomCapMicroUsd,
      maxRoomsPerDay: MAX_ROOMS_PER_DAY,
    });
    if (!result.ok) return failure(result);
    const response: CreateRoomResponse = {
      room: result.room,
      host_token: hostToken,
      realtime: deps.realtime,
    };
    return json(response, 201);
  });

  // POST /api/majlis/join
  const join = guarded(async (store, request) => {
    const refused = crossSite(request) ?? limit(deps.limiters.readers, request);
    if (refused) return refused;
    const address = clientAddress(request);
    const wrong = deps.limiters.wrongCodes.peek(address, deps.now());
    if (!wrong.allowed) {
      return errorResponse(
        429,
        "rate_limited",
        "Too many wrong codes from this network. Wait a few minutes.",
        wrong.retryAfterSeconds * 1000,
      );
    }
    const body = await readJson(request);
    if (!body.ok) return body.response;
    if (!isRecord(body.data)) return invalid("Send a code and a language.");
    const { code, lang, reader_id: readerId } = body.data;
    const digits = typeof code === "string" ? code.replace(/\s+/g, "") : code;
    if (!isRoomCode(digits)) return invalid("A room code has 6 digits.");
    if (!isPickableLanguage(lang)) return invalid("Pick a language from the list.");
    if (readerId !== undefined && readerId !== null && !isUuid(readerId)) {
      return invalid("reader_id must be the id this phone was given.");
    }
    const reader = typeof readerId === "string" ? readerId.toLowerCase() : newReaderId();

    const result = await store.join({
      code: digits,
      readerId: reader,
      lang,
      backfill: JOIN_BACKFILL_LINES,
      windowS: READER_WINDOW_S,
      maxReaders: MAX_READERS_PER_ROOM,
    });
    if (!result.ok) {
      if (result.error === "not_found") {
        deps.limiters.wrongCodes.hit(address, deps.now());
        return errorResponse(
          404,
          "room_not_found",
          "No open room has this code. Check the code with the host.",
        );
      }
      return failure(result);
    }
    const response: JoinResponse = {
      room: result.room,
      reader_id: reader,
      lines: result.lines,
      realtime: deps.realtime,
    };
    return json(response);
  });

  // GET /api/majlis/rooms/[roomId]
  const room = guarded(async (store, request, roomId: string) => {
    const refused = limit(deps.limiters.reads, request);
    if (refused) return refused;
    if (!isUuid(roomId)) return roomNotFound();
    const result = await store.roomPublic({ roomId, windowS: READER_WINDOW_S });
    if (!result.ok) return failure(result);
    const response: RoomResponse = {
      room: result.room,
      questions: result.questions,
      realtime: deps.realtime,
    };
    return json(response, 200, CDN_ONE_SECOND);
  });

  // GET /api/majlis/rooms/[roomId]/lines?after=N&limit=M
  const linesAfter = guarded(async (store, request, roomId: string) => {
    const refused = limit(deps.limiters.reads, request);
    if (refused) return refused;
    if (!isUuid(roomId)) return roomNotFound();
    const params = new URL(request.url).searchParams;
    const after = Number(params.get("after") ?? "-1");
    const count = Number(params.get("limit") ?? String(PAGE_LINES));
    if (!Number.isInteger(after) || after < -1 || after > MAX_SEQ) {
      return invalid(`after must be a whole number from -1 to ${MAX_SEQ}.`);
    }
    if (!Number.isInteger(count) || count < 1 || count > PAGE_LINES) {
      return invalid(`limit must be a whole number from 1 to ${PAGE_LINES}.`);
    }
    const result = await store.linesAfter({
      roomId,
      after,
      limit: count,
      windowS: READER_WINDOW_S,
    });
    if (!result.ok) return failure(result);
    const response: LinesAfterResponse = { room: result.room, lines: result.lines };
    return json(response, 200, CDN_ONE_SECOND);
  });

  // POST /api/majlis/rooms/[roomId]/lines (host)
  const sendLines = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.hosts, request);
    if (refused) return refused;
    const hash = hostHash(request);
    if (hash === null) return noToken();
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const parsed = parseIncomingLines(body.data);
    if (!parsed.ok) return parsed.response;
    const lines = parsed.lines;

    // Each line's text is its cache key (see parseIncomingLines). The
    // reservation covers a call with every line in every reading language;
    // the call made below sends no more than that.
    const keys = lines.map((line) => line.ar);
    const reserve =
      deps.translator === null
        ? 0
        : linesBudget(
            model,
            keys,
            READING_LANGUAGES.map((language) => language.code),
          ).reserve;

    const begin = await store.beginLines({
      roomId,
      hostHash: hash,
      seqs: lines.map((line) => line.seq),
      textKeys: keys,
      reserve,
      dayCap: deps.dayCapMicroUsd,
      maxLines: MAX_LINES_PER_ROOM,
      windowS: READER_WINDOW_S,
      minGapMs: MIN_GAP_MS,
      msgsPerS: TARGET_DELIVERIES_PER_S,
    });
    if (!begin.ok) return failure(begin);

    const gapMs = begin.gap_ms ?? MIN_GAP_MS;
    const existingSeqs = new Set(begin.existing.map((line) => line.seq));
    const fresh = lines.filter((line) => !existingSeqs.has(line.seq));
    const langs = translationLanguages(begin.langs);

    // Translations: the cache first (clip lines played before), then one
    // call for everything still missing.
    const translations = fresh.map((line) => {
      const cached = begin.cached[line.ar] ?? {};
      const tr: Record<string, string> = {};
      for (const lang of langs) {
        if (cached[lang]) tr[lang] = cached[lang];
      }
      return tr;
    });
    const needing = fresh
      .map((_, index) => index)
      .filter((index) => langs.some((lang) => !translations[index][lang]));

    let reason: TranslateShortfall | null = null;
    let actual = 0;
    const freshCache: FreshTranslation[] = [];
    if (needing.length > 0) {
      const needLangs = langs.filter((lang) =>
        needing.some((index) => !translations[index][lang]),
      );
      const texts = needing.map((index) => fresh[index].ar);
      const budget = linesBudget(model, texts, needLangs);
      if (deps.translator === null) {
        reason = "unavailable";
      } else if (begin.reserved <= 0 || budget.reserve > begin.reserved) {
        // No budget was left. The reservation counts every line in every
        // reading language, so whenever it was made it covers this call.
        reason = "budget";
      } else {
        try {
          const result = await deps.translator.translateLines({
            lines: texts,
            languages: needLangs,
            maxOutputTokens: budget.maxOutputTokens,
            timeoutMs: LINE_TRANSLATE_TIMEOUT_MS,
          });
          actual = cost(result.usage, begin.reserved);
          // A clip line's translations are kept for the next time the clip
          // plays. A batch can hold the same text twice, and the database
          // refuses to write one row twice in one statement, so each text
          // and language is kept once: the first one.
          const kept = new Set<string>();
          needing.forEach((index, position) => {
            for (const lang of needLangs) {
              const text = result.translations[lang]?.[position];
              if (!text || translations[index][lang]) continue;
              translations[index][lang] = text;
              const cacheKey = `${lang}:${fresh[index].ar}`;
              if (fresh[index].src === "clip" && !kept.has(cacheKey)) {
                kept.add(cacheKey);
                freshCache.push({ text_key: fresh[index].ar, lang, text_out: text });
              }
            }
          });
        } catch (error) {
          deps.log?.(
            `majlis translate: ${error instanceof Error ? error.message : "unknown error"}`,
          );
          reason = "failed";
          // What a failed call cost is not known, so the room keeps paying
          // the most it could have cost.
          actual = begin.reserved;
        }
      }
    }

    const newLines: NewLine[] = fresh.map((line, index) => ({
      seq: line.seq,
      ar: line.ar,
      tr: translations[index],
      terms: termsOf(line.ar),
      src: line.src,
      start_s: line.start,
      end_s: line.end,
    }));
    let stored: MajlisLine[] = [];
    if (newLines.length > 0 || begin.reserved > 0) {
      const commit = await store.commitLines({
        roomId,
        lines: newLines,
        fresh: freshCache,
        reserved: begin.reserved,
        actual,
      });
      if (!commit.ok) return failure(commit);
      stored = commit.lines;
    }

    const bySeq = new Map<number, MajlisLine>();
    for (const line of [...begin.existing, ...stored]) bySeq.set(line.seq, line);
    const all = [...bySeq.values()].sort((a, b) => a.seq - b.seq);

    const event: LinesEvent = { v: 1, lines: all, phones: begin.phones };
    const delivered = await deliver(begin.topic, EVENT_LINES, event);
    const translated = coverage(stored, langs);
    const response: SendLinesResponse = {
      lines: all,
      delivered,
      translated,
      reason: translated === "all" ? null : (reason ?? "failed"),
      phones: begin.phones,
      langs,
      gap_ms: gapMs,
    };
    return json(response);
  });

  // POST /api/majlis/rooms/[roomId]/readers: a phone is still reading, or
  // changed its language.
  const touch = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.readers, request);
    if (refused) return refused;
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    if (!isRecord(body.data)) return invalid("Send reader_id and lang.");
    const { reader_id: readerId, lang } = body.data;
    if (!isUuid(readerId)) return invalid("reader_id must be the id this phone was given.");
    if (!isPickableLanguage(lang)) return invalid("Pick a language from the list.");
    const result = await store.touchReader({
      roomId,
      readerId: readerId.toLowerCase(),
      lang,
      windowS: READER_WINDOW_S,
    });
    if (!result.ok) return failure(result);
    return json({ room: result.room });
  });

  // POST /api/majlis/rooms/[roomId]/backfill: earlier lines in a language
  // no phone read before.
  const backfill = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.readers, request);
    if (refused) return refused;
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    if (!isRecord(body.data)) return invalid("Send reader_id and lang.");
    const { reader_id: readerId, lang } = body.data;
    if (!isUuid(readerId)) return invalid("reader_id must be the id this phone was given.");
    if (!isPickableLanguage(lang)) return invalid("Pick a language from the list.");
    const nothing = (reason: TranslateShortfall | null): Response => {
      const response: BackfillResponse = { lines: [], busy: false, remaining: false, reason };
      return json(response);
    };
    if (!isTranslationLanguage(lang)) return nothing(null);

    const begin = await store.beginBackfill({
      roomId,
      readerId: readerId.toLowerCase(),
      lang,
      limit: BACKFILL_LINES,
      claimS: BACKFILL_CLAIM_S,
    });
    if (!begin.ok) return failure(begin);
    if (begin.busy) {
      const response: BackfillResponse = {
        lines: [],
        busy: true,
        retry_after_ms: begin.retry_after_ms ?? 3000,
        remaining: true,
        reason: null,
      };
      return json(response);
    }
    const todo = begin.todo ?? [];
    if (todo.length === 0) return nothing(null);

    // Ends this request's claim, with whatever was translated.
    const claimedAt = begin.claimed_at ?? null;
    const finish = (items: { seq: number; text_out: string }[], reserved: number, spent: number) =>
      store.addTranslations({ roomId, lang, items, reserved, actual: spent, claimedAt });

    if (deps.translator === null) {
      const done = await finish([], 0, 0);
      if (!done.ok) return failure(done);
      return nothing("unavailable");
    }
    const texts = todo.map((line) => line.ar);
    const budget = linesBudget(model, texts, [lang]);
    const reserve = budget.reserve;
    const reserved = await store.reserve({ roomId, amount: reserve, dayCap: deps.dayCapMicroUsd });
    if (!reserved) {
      const done = await finish([], 0, 0);
      if (!done.ok) return failure(done);
      return nothing("budget");
    }

    let items: { seq: number; text_out: string }[] = [];
    let spent = reserve;
    let reason: TranslateShortfall | null = null;
    try {
      const result = await deps.translator.translateLines({
        lines: texts,
        languages: [lang],
        maxOutputTokens: budget.maxOutputTokens,
        timeoutMs: BATCH_TRANSLATE_TIMEOUT_MS,
      });
      spent = cost(result.usage, reserve);
      const translated = result.translations[lang] ?? [];
      items = todo
        .map((line, index) => ({ seq: line.seq, text_out: translated[index] ?? "" }))
        .filter((item) => item.text_out !== "");
    } catch (error) {
      deps.log?.(`majlis backfill: ${error instanceof Error ? error.message : "unknown error"}`);
      reason = "failed";
    }
    const done = await finish(items, reserve, spent);
    if (!done.ok) return failure(done);
    const response: BackfillResponse = {
      lines: done.lines,
      busy: false,
      remaining: reason === null && todo.length === BACKFILL_LINES,
      reason,
    };
    return json(response);
  });

  // POST /api/majlis/rooms/[roomId]/prepare (host): translates the lines of
  // a recorded clip before it plays, so playback needs no live call.
  const prepare = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.hosts, request);
    if (refused) return refused;
    const hash = hostHash(request);
    if (hash === null) return noToken();
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    if (!isRecord(body.data) || !Array.isArray(body.data.lines)) {
      return invalid("The body must have a lines array.");
    }
    const raw = body.data.lines;
    if (raw.length === 0) return invalid("Send at least one line.");
    if (raw.length > PREPARE_BATCH_LINES) {
      return errorResponse(
        413,
        "request_too_large",
        `Prepare at most ${PREPARE_BATCH_LINES} lines in one request.`,
      );
    }
    const keys: string[] = [];
    for (const line of raw) {
      if (typeof line !== "string" || line.trim() === "") {
        return invalid("Every line must be Arabic text.");
      }
      const key = textKey(line);
      if (charCount(key) > MAX_LINE_CHARS) {
        return errorResponse(
          413,
          "request_too_large",
          `A line can have at most ${MAX_LINE_CHARS} characters.`,
        );
      }
      if (!keys.includes(key)) keys.push(key);
    }
    let langs = READING_LANGUAGES.map((language) => language.code);
    if (body.data.langs !== undefined) {
      const asked = body.data.langs;
      if (!Array.isArray(asked) || !asked.every((code) => isTranslationLanguage(code))) {
        return invalid("langs must list reading language codes.");
      }
      langs = translationLanguages(asked as string[]);
    }

    const view = await store.hostView({ roomId, hostHash: hash, windowS: READER_WINDOW_S });
    if (!view.ok) return failure(view);

    const cached = await store.cacheGet({ roomId, textKeys: keys, langs });
    const has = (key: string, lang: string, extra: CacheItem[]) =>
      Boolean(cached[key]?.[lang]) ||
      extra.some((item) => item.text_key === key && item.lang === lang);
    const need = keys.filter((key) => langs.some((lang) => !has(key, lang, [])));
    const ready = (extra: CacheItem[]) =>
      keys.filter((key) => langs.every((lang) => has(key, lang, extra))).length;
    const answer = (extra: CacheItem[], reason: TranslateShortfall | null): Response => {
      const response: PrepareResponse = { ready: ready(extra), total: keys.length, reason };
      return json(response);
    };
    if (need.length === 0 || langs.length === 0) return answer([], null);
    if (deps.translator === null) return answer([], "unavailable");

    const needLangs = langs.filter((lang) => need.some((key) => !has(key, lang, [])));
    const budget = linesBudget(model, need, needLangs);
    const reserve = budget.reserve;
    const reserved = await store.reserve({ roomId, amount: reserve, dayCap: deps.dayCapMicroUsd });
    if (!reserved) return answer([], "budget");

    let items: CacheItem[] = [];
    let spent = reserve;
    let reason: TranslateShortfall | null = null;
    try {
      const result = await deps.translator.translateLines({
        lines: need,
        languages: needLangs,
        maxOutputTokens: budget.maxOutputTokens,
        timeoutMs: BATCH_TRANSLATE_TIMEOUT_MS,
      });
      spent = cost(result.usage, reserve);
      items = need.flatMap((key, index) =>
        needLangs
          .filter((lang) => !cached[key]?.[lang])
          .map((lang) => ({
            text_key: key,
            lang,
            text_out: result.translations[lang]?.[index] ?? "",
          }))
          .filter((item) => item.text_out !== ""),
      );
    } catch (error) {
      deps.log?.(`majlis prepare: ${error instanceof Error ? error.message : "unknown error"}`);
      reason = "failed";
    }
    await store.cachePut({ roomId, items, reserved: reserve, actual: spent });
    return answer(items, reason ?? (ready(items) === keys.length ? null : "failed"));
  });

  // POST /api/majlis/rooms/[roomId]/questions: a visitor's question for the
  // host to approve.
  const ask = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.readers, request);
    if (refused) return refused;
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    if (!isRecord(body.data)) return invalid("Send reader_id, lang and text.");
    const { reader_id: readerId, lang, text } = body.data;
    if (!isUuid(readerId)) return invalid("reader_id must be the id this phone was given.");
    if (!isPickableLanguage(lang)) return invalid("Pick a language from the list.");
    if (typeof text !== "string" || text.trim() === "") return invalid("Type a question.");
    const question = text.trim();
    const chars = charCount(question);
    if (chars > MAX_QUESTION_CHARS) {
      return invalid(`A question can have at most ${MAX_QUESTION_CHARS} characters.`);
    }
    const budget = deps.translator === null ? null : questionBudget(model, question, lang);
    const reserve = budget?.reserve ?? 0;
    const reader = readerId.toLowerCase();
    const begin = await store.beginQuestion({
      roomId,
      readerId: reader,
      maxPerReader: QUESTIONS_PER_READER,
      maxPerRoom: QUESTIONS_PER_ROOM,
      reserve,
      dayCap: deps.dayCapMicroUsd,
    });
    if (!begin.ok) return failure(begin);

    let arabic: string | null = null;
    let spent = 0;
    if (deps.translator !== null && budget !== null && begin.reserved > 0) {
      try {
        const result = await deps.translator.translateQuestion({
          text: question,
          language: lang,
          maxOutputTokens: budget.maxOutputTokens,
          timeoutMs: LINE_TRANSLATE_TIMEOUT_MS,
        });
        arabic = result.arabic === "" ? null : result.arabic;
        spent = cost(result.usage, begin.reserved);
      } catch (error) {
        deps.log?.(`majlis question: ${error instanceof Error ? error.message : "unknown error"}`);
        spent = begin.reserved;
      }
    }
    const commit = await store.commitQuestion({
      roomId,
      readerId: reader,
      lang,
      text: question,
      textAr: arabic,
      reserved: begin.reserved,
      actual: spent,
    });
    if (!commit.ok) return failure(commit);
    const response: AskResponse = { question: { id: commit.id, status: "pending" } };
    return json(response, 201);
  });

  // POST /api/majlis/rooms/[roomId]/questions/[questionId] (host)
  const decide = guarded(async (store, request, roomId: string, questionId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.hosts, request);
    if (refused) return refused;
    const hash = hostHash(request);
    if (hash === null) return noToken();
    if (!isUuid(roomId)) return roomNotFound();
    if (!isUuid(questionId)) {
      return errorResponse(404, "not_found", "That question is not in this room.");
    }
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const decision = isRecord(body.data) ? body.data.decision : undefined;
    if (decision !== "approved" && decision !== "rejected") {
      return invalid('decision must be "approved" or "rejected".');
    }
    const result = await store.decideQuestion({
      roomId,
      hostHash: hash,
      questionId: questionId.toLowerCase(),
      decision,
    });
    if (!result.ok) return failure(result);
    let delivered = true;
    if (result.changed && result.question.status === "approved") {
      const { id, lang, text, ar, decided_at: decidedAt } = result.question;
      const event: QuestionEvent = {
        v: 1,
        question: { id, lang, text, ar, decided_at: decidedAt },
      };
      delivered = await deliver(result.topic, EVENT_QUESTION, event);
    }
    const response: DecideResponse = {
      question: result.question,
      changed: result.changed,
      delivered,
    };
    return json(response);
  });

  // GET /api/majlis/rooms/[roomId]/host (host)
  const hostView = guarded(async (store, request, roomId: string) => {
    const refused = limit(deps.limiters.hosts, request);
    if (refused) return refused;
    const hash = hostHash(request);
    if (hash === null) return noToken();
    if (!isUuid(roomId)) return roomNotFound();
    const result = await store.hostView({ roomId, hostHash: hash, windowS: READER_WINDOW_S });
    if (!result.ok) return failure(result);
    const response: HostViewResponse = { room: result.room, questions: result.questions };
    return json(response);
  });

  const HOST_ACTIONS: readonly HostAction[] = ["end", "reopen", "save", "unsave", "delete"];

  // POST /api/majlis/rooms/[roomId]/host (host)
  const hostAction = guarded(async (store, request, roomId: string) => {
    const refused = crossSite(request) ?? limit(deps.limiters.hosts, request);
    if (refused) return refused;
    const hash = hostHash(request);
    if (hash === null) return noToken();
    if (!isUuid(roomId)) return roomNotFound();
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const action = isRecord(body.data) ? body.data.action : undefined;
    if (typeof action !== "string" || !HOST_ACTIONS.includes(action as HostAction)) {
      return invalid(`action must be one of: ${HOST_ACTIONS.join(", ")}.`);
    }
    const result = await store.hostAction({ roomId, hostHash: hash, action });
    if (!result.ok) return failure(result);

    let delivered = true;
    const status: StateEvent["status"] | null =
      action === "end" ? "ended" : action === "reopen" ? "open" : action === "delete" ? "deleted" : null;
    const topic = result.room?.topic ?? result.topic;
    if (status !== null && topic !== undefined) {
      const event: StateEvent = { v: 1, status };
      delivered = await deliver(topic, EVENT_STATE, event);
    }
    const response: HostActionResponse = {
      room: result.room ?? null,
      deleted: result.deleted === true,
      delivered,
    };
    return json(response);
  });

  return {
    createRoom,
    join,
    room,
    linesAfter,
    sendLines,
    touch,
    backfill,
    prepare,
    ask,
    decide,
    hostView,
    hostAction,
  };
}

export type MajlisHandlers = ReturnType<typeof createMajlisHandlers>;
