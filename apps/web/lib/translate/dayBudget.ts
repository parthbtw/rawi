import { createHmac } from "node:crypto";
import { DAY_BUDGET_TIMEOUT_MS } from "@/lib/translate/limits";

// The translate route's spending cap for one day, for all visitors
// together, and each address's share of it. Before each call to OpenAI the
// route reserves the most the call can cost (reserveFor in openai.ts), and
// afterwards it settles the reservation to what the call really cost.
//
// With the database (supabase/migrations/20261214210000_translate_days.sql
// and 20261214220000_translate_address_days.sql) every server shares one
// count, so the caps hold however many servers run the route. Without it
// (local runs, tests and preview builds, which have no secret key) each
// server keeps its own count in memory.
//
// A day is a calendar day in the UAE (UTC+4, no daylight saving time), so
// the caps start again at midnight there.

// Which cap refused a call: the day's cap for everyone, or the share of one
// address.
export type Refusal = "day" | "address";

export type Booking =
  | { ok: true; day: string }
  | { ok: false; reason: Refusal; retryAfterSeconds: number };

export type DayBudget = {
  // Reserves `amount` millionths of a US dollar of today's budget for a
  // call from `address` (shareAddress), or answers which cap that would
  // pass and how long until the next day.
  reserve(amount: number, address: string): Promise<Booking>;
  // Replaces a reservation made on `day` by what the call really cost.
  settle(day: string, address: string, reserved: number, actual: number): Promise<void>;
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

// The address whose share a call counts against: an IPv4 address as it is,
// an IPv6 address by its first 64 bits, the part one home or phone network
// gets, so a script cannot take a new share with each address of its
// network. Anything else counts as it is.
export function shareAddress(visitor: string): string {
  const value = visitor.trim().toLowerCase().replace(/%.*$/, "");
  if (!value.includes(":")) return value;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
  if (mapped) return mapped[1];
  const halves = value.split("::");
  if (halves.length > 2) return value;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const groups =
    halves.length === 2
      ? [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail]
      : head;
  if (groups.length !== 8 || !groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
    return value;
  }
  const prefix = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

// One server's own count, for runs without the database.
export function memoryDayBudget(
  capMicroUsd: number,
  addressCapMicroUsd: number,
  now: () => number,
): DayBudget {
  let day = "";
  let spent = 0;
  let addresses = new Map<string, number>();
  return {
    async reserve(amount, address) {
      const at = now();
      const today = uaeDay(at);
      if (today !== day) {
        day = today;
        spent = 0;
        addresses = new Map();
      }
      if (spent + amount > capMicroUsd) {
        return { ok: false, reason: "day", retryAfterSeconds: secondsToNextUaeDay(at) };
      }
      const addressSpent = addresses.get(address) ?? 0;
      if (addressSpent + amount > addressCapMicroUsd) {
        return { ok: false, reason: "address", retryAfterSeconds: secondsToNextUaeDay(at) };
      }
      spent += amount;
      addresses.set(address, addressSpent + amount);
      return { ok: true, day };
    },
    async settle(reservedOn, address, reserved, actual) {
      if (reservedOn !== day) return;
      spent = Math.max(0, spent + actual - reserved);
      const addressSpent = addresses.get(address);
      if (addressSpent !== undefined) {
        addresses.set(address, Math.max(0, addressSpent + actual - reserved));
      }
    },
  };
}

export type DatabaseDayBudgetOptions = {
  url: string;
  secretKey: string;
  capMicroUsd: number;
  addressCapMicroUsd: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

// What the database stores for an address: a hash keyed with the secret
// key, so the table never holds an address and nobody without the key can
// tell which hash belongs to which address.
export function addressHash(secretKey: string, address: string): string {
  return createHmac("sha256", secretKey).update(address).digest("base64url");
}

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
    name: "translate_reserve_share" | "translate_settle_share",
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
    async reserve(amount, address) {
      const value = await call("translate_reserve_share", {
        p_address: addressHash(options.secretKey, address),
        p_amount: amount,
        p_day_cap: options.capMicroUsd,
        p_address_cap: options.addressCapMicroUsd,
      });
      if (value.ok === true && typeof value.day === "string") {
        return { ok: true, day: value.day };
      }
      if (value.ok === false) {
        const seconds = Number(value.retry_after_s);
        return {
          ok: false,
          reason: value.reason === "address" ? "address" : "day",
          retryAfterSeconds: Number.isFinite(seconds) && seconds >= 1 ? Math.ceil(seconds) : 3600,
        };
      }
      throw new DayBudgetError(
        "Database function translate_reserve_share sent an answer of the wrong shape.",
      );
    },

    async settle(day, address, reserved, actual) {
      await call("translate_settle_share", {
        p_day: day,
        p_address: addressHash(options.secretKey, address),
        p_reserved: reserved,
        p_actual: actual,
      });
    },
  };
}
