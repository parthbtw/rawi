// English under each Listen caption line, from POST /api/translate.
//
// The route lets one address make 1,200 requests that reach OpenAI in 10
// minutes (lib/translate/limits.ts), shared by the phones on one Wi-Fi.
// One person talking normally finishes a phrase every 3 to 5 seconds, so
// Listen asks for each phrase's English as soon as the phrase is final:
// one request at a time, from a budget of 20 that refills by one every 3.6
// seconds. Only a long burst of fast speech can empty it, and then waiting
// lines go together in the next request, at most one refill later. When
// the route's spending cap for the day is used up, English stops for the
// session and the captions carry on in Arabic. Every number is here.

import {
  MAX_CHARS_PER_LINE,
  MAX_CHARS_PER_REQUEST,
  MAX_LINES_PER_REQUEST,
} from "@/lib/translate/limits";
import type { TranslateErrorCode, TranslateLine } from "@/lib/translate/types";

// Requests that may go at once, then one more every REFILL_MS: at most
// 20 + 166 = 186 in 10 minutes, so 5 phones on one Wi-Fi stay under the
// route's 1,200 with room for /clip sessions (about 13 requests each).
export const TRANSLATE_BURST = 20;
export const TRANSLATE_REFILL_MS = 3_600;
// Waits after a refused or failed request. A 429 says how long itself.
export const RATE_LIMIT_WAIT_MS = 60_000;
export const OFFLINE_WAIT_MS = [5_000, 10_000, 20_000, 40_000, 60_000];
// A line whose request failed this many times is given up.
export const MAX_ATTEMPTS = 2;

export type LineTranslation =
  | { status: "waiting" }
  | { status: "done"; text: string }
  | { status: "failed" };

// How English lines are doing: "working", or why they wait or stopped.
// "spent": the route's budget for the day is used up, so English stops.
export type TranslationHealth = "working" | "limited" | "offline" | "unavailable" | "spent";

export type SendResult =
  | { ok: true; lines: { id: number; text_en: string }[] }
  | { ok: false; code: TranslateErrorCode | "network"; retryAfterMs?: number };

export type SendBatch = (lines: TranslateLine[], signal: AbortSignal) => Promise<SendResult>;

type Clock = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type TranslationQueueOptions = {
  send?: SendBatch;
  clock?: Clock;
  burst?: number;
  refillMs?: number;
  onChange?: () => void;
};

type Waiting = TranslateLine & { attempts: number };

export class TranslationQueue {
  private readonly send: SendBatch;
  private readonly clock: Clock;
  private readonly burst: number;
  private readonly refillMs: number;
  private readonly onChange: () => void;
  private readonly results = new Map<number, LineTranslation>();
  private queue: Waiting[] = [];
  private tokens: number;
  // When the budget last refilled; set at the first request, so making a
  // queue reads no clock (the page also renders on the server).
  private refilledAt: number | null = null;
  // No request before this time (a 429 or a lost connection).
  private holdUntil = 0;
  private offlineTries = 0;
  private inFlight: AbortController | null = null;
  private timer: unknown = null;
  private disposed = false;
  health: TranslationHealth = "working";

  constructor(options: TranslationQueueOptions = {}) {
    this.send = options.send ?? sendToRoute;
    this.clock = options.clock ?? realClock;
    this.burst = options.burst ?? TRANSLATE_BURST;
    this.refillMs = options.refillMs ?? TRANSLATE_REFILL_MS;
    this.onChange = options.onChange ?? (() => undefined);
    this.tokens = this.burst;
  }

  get(id: number): LineTranslation | undefined {
    return this.results.get(id);
  }

  // Queues one final caption line. Each id is translated once.
  add(line: TranslateLine): void {
    this.addAll([line]);
  }

  // Queues final caption lines that arrived together, such as the lines of
  // one piece. They go in one request, so they spend one share of the
  // budget between them, not one each.
  addAll(lines: readonly TranslateLine[]): void {
    if (this.disposed) return;
    let changed = false;
    let queued = false;
    for (const line of lines) {
      if (this.results.has(line.id)) continue;
      changed = true;
      const text = line.text.trim();
      if (text === "" || text.length > MAX_CHARS_PER_LINE || this.stopped()) {
        this.results.set(line.id, { status: "failed" });
        continue;
      }
      this.results.set(line.id, { status: "waiting" });
      this.queue.push({ id: line.id, text, attempts: 0 });
      queued = true;
    }
    if (changed) this.onChange();
    if (queued) this.pump();
  }

  // Tries again at once, for example when the phone is back online.
  retryNow(): void {
    if (this.disposed || this.stopped()) return;
    this.holdUntil = 0;
    this.offlineTries = 0;
    this.pump();
  }

  // English has stopped for this session: no translation on this server,
  // or no budget left today.
  private stopped(): boolean {
    return this.health === "unavailable" || this.health === "spent";
  }

  dispose(): void {
    this.disposed = true;
    this.inFlight?.abort();
    this.inFlight = null;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private refill(now: number): number {
    if (this.refilledAt === null || this.tokens >= this.burst) {
      this.refilledAt = now;
      return now;
    }
    const gained = Math.floor((now - this.refilledAt) / this.refillMs);
    if (gained > 0) {
      this.tokens = Math.min(this.burst, this.tokens + gained);
      this.refilledAt += gained * this.refillMs;
    }
    return this.refilledAt;
  }

  private wake(at: number): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(
      () => {
        this.timer = null;
        this.pump();
      },
      Math.max(0, at - this.clock.now()),
    );
  }

  private pump(): void {
    if (this.disposed || this.inFlight !== null || this.queue.length === 0) return;
    const now = this.clock.now();
    if (now < this.holdUntil) {
      this.wake(this.holdUntil);
      return;
    }
    const refilledAt = this.refill(now);
    if (this.tokens < 1) {
      this.wake(refilledAt + this.refillMs);
      return;
    }
    this.tokens -= 1;

    const batch: Waiting[] = [];
    let chars = 0;
    while (
      this.queue.length > 0 &&
      batch.length < MAX_LINES_PER_REQUEST &&
      chars + this.queue[0].text.length <= MAX_CHARS_PER_REQUEST
    ) {
      const next = this.queue.shift() as Waiting;
      chars += next.text.length;
      batch.push(next);
    }
    const controller = new AbortController();
    this.inFlight = controller;
    this.send(
      batch.map(({ id, text }) => ({ id, text })),
      controller.signal,
    ).then(
      (result) => this.settle(controller, batch, result),
      () => this.settle(controller, batch, { ok: false, code: "network" }),
    );
  }

  private settle(controller: AbortController, batch: Waiting[], result: SendResult): void {
    if (this.inFlight !== controller || this.disposed) return;
    this.inFlight = null;
    if (result.ok) {
      const english = new Map(result.lines.map((line) => [line.id, line.text_en.trim()]));
      for (const line of batch) {
        const text = english.get(line.id) ?? "";
        this.results.set(line.id, text === "" ? { status: "failed" } : { status: "done", text });
      }
      this.health = "working";
      this.offlineTries = 0;
    } else if (result.code === "translation_unavailable" || result.code === "daily_limit") {
      // No translation on this server (a preview, or no key), or none left
      // today for anyone: stop asking. The captions carry on in Arabic.
      this.health = result.code === "daily_limit" ? "spent" : "unavailable";
      for (const line of [...batch, ...this.queue]) this.results.set(line.id, { status: "failed" });
      this.queue = [];
    } else if (result.code === "rate_limited") {
      this.health = "limited";
      this.queue.unshift(...batch);
      // One request may go once the wait is over, then the budget refills.
      this.tokens = 0;
      this.holdUntil = this.clock.now() + (result.retryAfterMs ?? RATE_LIMIT_WAIT_MS);
      this.refilledAt = this.holdUntil - this.refillMs;
    } else if (result.code === "network") {
      this.health = "offline";
      this.queue.unshift(...batch);
      // The request did not count against the route's budget.
      this.tokens = Math.min(this.burst, this.tokens + 1);
      const wait = OFFLINE_WAIT_MS[Math.min(this.offlineTries, OFFLINE_WAIT_MS.length - 1)];
      this.offlineTries += 1;
      this.holdUntil = this.clock.now() + wait;
    } else {
      // translation_failed and the rest: try each line once more.
      const again: Waiting[] = [];
      for (const line of batch) {
        line.attempts += 1;
        if (line.attempts >= MAX_ATTEMPTS) this.results.set(line.id, { status: "failed" });
        else again.push(line);
      }
      this.queue.unshift(...again);
    }
    this.onChange();
    this.pump();
  }
}

// POST /api/translate, as lib/translate/client.ts does, plus the wait a
// 429 asks for.
export const sendToRoute: SendBatch = async (lines, signal) => {
  let response: Response;
  try {
    response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines }),
      signal,
    });
  } catch {
    return { ok: false, code: "network" };
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const code = (payload as { error?: { code?: TranslateErrorCode } } | null)?.error?.code;
    const retryAfter = Number(response.headers.get("Retry-After"));
    return {
      ok: false,
      code: code ?? "translation_failed",
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
    };
  }
  const answered = (payload as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(answered)) return { ok: false, code: "translation_failed" };
  return {
    ok: true,
    lines: answered
      .filter(
        (line): line is { id: number; text_en: string } =>
          typeof line === "object" &&
          line !== null &&
          typeof (line as { id?: unknown }).id === "number" &&
          typeof (line as { text_en?: unknown }).text_en === "string",
      )
      .map(({ id, text_en }) => ({ id, text_en })),
  };
};
