import { DAY_BUDGET_TIMEOUT_MS } from "@/lib/translate/limits";

// The translate route's spending cap for one day, for all visitors
// together. Before each call to OpenAI the route reserves the most the call
// can cost (reserveFor in openai.ts), and afterwards it settles the
// reservation to what the call really cost.
//
// With the database (supabase/migrations/20261214210000_translate_days.sql)
// every server shares one count, so the cap holds however many servers run
// the route. Without it (local runs, tests and preview builds, which have no
// secret key) each server keeps its own count in memory.
//
// A day is a calendar day in the UAE (UTC+4, no daylight saving time), so
// the cap starts again at midnight there.

export type Booking = { ok: true; day: string } | { ok: false; retryAfterSeconds: number };

export type DayBudget = {
  // Reserves `amount` millionths of a US dollar of today's budget, or
  // answers how long until the next day when that would pass the cap.
  reserve(amount: number): Promise<Booking>;
  // Replaces a reservation made on `day` by what the call really cost.
  settle(day: string, reserved: number, actual: number): Promise<void>;
};

export class DayBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DayBudgetError";
  }
}

const UAE_OFFSET_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// The date in the UAE at `now`, as YYYY-MM-DD.
export function uaeDay(now: number): string {
  return new Date(now + UAE_OFFSET_MS).toISOString().slice(0, 10);
}

// Whole seconds from `now` until the next midnight in the UAE, at least 1.
export function secondsToNextUaeDay(now: number): number {
  const local = now + UAE_OFFSET_MS;
  const next = (Math.floor(local / DAY_MS) + 1) * DAY_MS;
  return Math.max(1, Math.ceil((next - local) / 1000));
}

// One server's own count, for runs without the database.
export function memoryDayBudget(capMicroUsd: number, now: () => number): DayBudget {
  let day = "";
  let spent = 0;
  return {
    async reserve(amount) {
      const at = now();
      const today = uaeDay(at);
      if (today !== day) {
        day = today;
        spent = 0;
      }
      if (spent + amount > capMicroUsd) {
        return { ok: false, retryAfterSeconds: secondsToNextUaeDay(at) };
      }
      spent += amount;
      return { ok: true, day };
    },
    async settle(reservedOn, reserved, actual) {
      if (reservedOn === day) spent = Math.max(0, spent + actual - reserved);
    },
  };
}

export type DatabaseDayBudgetOptions = {
  url: string;
  secretKey: string;
  capMicroUsd: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The count in the database, through two database functions called with
// the secret key (the server's role). The key goes on the apikey header,
// as lib/majlis/supabase.ts does, and never reaches a browser.
export function databaseDayBudget(options: DatabaseDayBudgetOptions): DayBudget {
  const base = options.url.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DAY_BUDGET_TIMEOUT_MS;

  async function call(
    name: "translate_reserve" | "translate_settle",
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          apikey: options.secretKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch {
      throw new DayBudgetError(`The call to ${name} did not complete.`);
    }
    if (!response.ok) {
      // The body can name tables and values, so only the status is kept.
      await response.body?.cancel();
      throw new DayBudgetError(`Database function ${name} answered ${response.status}.`);
    }
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new DayBudgetError(`Database function ${name} sent an answer that is not JSON.`);
    }
    if (!isRecord(value) || typeof value.error === "string") {
      throw new DayBudgetError(`Database function ${name} refused the call.`);
    }
    return value;
  }

  return {
    async reserve(amount) {
      const value = await call("translate_reserve", {
        p_amount: amount,
        p_day_cap: options.capMicroUsd,
      });
      if (value.ok === true && typeof value.day === "string") {
        return { ok: true, day: value.day };
      }
      if (value.ok === false) {
        const seconds = Number(value.retry_after_s);
        return {
          ok: false,
          retryAfterSeconds: Number.isFinite(seconds) && seconds >= 1 ? Math.ceil(seconds) : 3600,
        };
      }
      throw new DayBudgetError("Database function translate_reserve sent an answer of the wrong shape.");
    },

    async settle(day, reserved, actual) {
      await call("translate_settle", { p_day: day, p_reserved: reserved, p_actual: actual });
    },
  };
}
