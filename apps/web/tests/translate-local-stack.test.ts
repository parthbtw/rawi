// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addressHash, databaseDayBudget, uaeDay } from "@/lib/translate/dayBudget";

// The day's spending cap and each address's share of it against Supabase's
// own Postgres and PostgREST running locally in Docker, with the
// translate_days and translate_address_days migrations applied. It runs
// only when these are set, and only against a local address:
//
//   RAWI_SUPABASE_TEST_URL              for example http://127.0.0.1:54321
//   RAWI_SUPABASE_TEST_SECRET_KEY       the local stack's made up secret key
//   RAWI_SUPABASE_TEST_PUBLISHABLE_KEY  its made up publishable key
//
// See lib/voicecard/README.md for the stack. CI skips this file. The test
// leaves today's count as it found it.

const url = process.env.RAWI_SUPABASE_TEST_URL ?? "";
const secretKey = process.env.RAWI_SUPABASE_TEST_SECRET_KEY ?? "";
const publishableKey = process.env.RAWI_SUPABASE_TEST_PUBLISHABLE_KEY ?? "";
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);

async function rows<T>(path: string): Promise<T[]> {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: secretKey, Accept: "application/json" },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as T[];
}

async function spentToday(): Promise<number> {
  const today = await rows<{ spent_micro_usd: number }>(
    `translate_days?select=spent_micro_usd&day=eq.${uaeDay(Date.now())}`,
  );
  return today[0]?.spent_micro_usd ?? 0;
}

async function spentBy(day: string, address: string): Promise<number | undefined> {
  const found = await rows<{ spent_micro_usd: number }>(
    `translate_address_days?select=spent_micro_usd&day=eq.${day}&address=eq.${encodeURIComponent(address)}`,
  );
  return found[0]?.spent_micro_usd;
}

describe.skipIf(!(isLocal && secretKey))("the day's spending cap on a local Supabase stack", () => {
  it("reserves, refuses past the day's cap and an address's share, settles, and keeps visitors out", async () => {
    const before = await spentToday();
    // A day's cap 1,000 above what is already spent today, 400 for one address.
    const budget = databaseDayBudget({
      url,
      secretKey,
      capMicroUsd: before + 1_000,
      addressCapMicroUsd: 400,
    });
    const run = Date.now();
    const a = `198.51.100.${run % 250}`;
    const b = `2001:db8:${(run % 65535).toString(16)}:1::/64`;

    const first = await budget.reserve(300, a);
    expect(first).toEqual({ ok: true, day: uaeDay(Date.now()) });
    if (!first.ok) throw new Error("not reserved");
    const day = first.day;
    const byAddress = await budget.reserve(200, a);
    expect(byAddress).toMatchObject({ ok: false, reason: "address" });
    if (!byAddress.ok) {
      expect(byAddress.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(byAddress.retryAfterSeconds).toBeLessThanOrEqual(24 * 60 * 60);
    }
    expect(await budget.reserve(400, b)).toEqual({ ok: true, day });
    expect(await budget.reserve(400, `${a}0`)).toMatchObject({ ok: false, reason: "day" });
    expect(await spentToday()).toBe(before + 700);

    // The table keeps a keyed hash of each address, never the address.
    expect(await spentBy(day, addressHash(secretKey, a))).toBe(300);
    expect(await spentBy(day, a)).toBeUndefined();

    // The call cost 100, so the address has 300 left.
    await budget.settle(day, a, 300, 100);
    expect(await spentToday()).toBe(before + 500);
    expect(await budget.reserve(300, a)).toEqual({ ok: true, day });
    expect(await spentBy(day, addressHash(secretKey, a))).toBe(400);

    // A visitor's key can neither call the functions nor read the tables.
    const calls: [string, Record<string, unknown>][] = [
      ["translate_reserve_share", { p_address: "x", p_amount: 1, p_day_cap: 1_000_000, p_address_cap: 1_000_000 }],
      ["translate_settle_share", { p_day: day, p_address: "x", p_reserved: 1_000_000, p_actual: 0 }],
    ];
    for (const [name, args] of calls) {
      const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: publishableKey, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      expect(response.status).toBe(401);
    }
    for (const table of ["translate_days", "translate_address_days"]) {
      const read = await fetch(`${url}/rest/v1/${table}?select=*`, {
        headers: { apikey: publishableKey },
      });
      expect(read.status).toBe(401);
    }

    // Back to where it was.
    await budget.settle(day, a, 100, 0);
    await budget.settle(day, a, 300, 0);
    await budget.settle(day, b, 400, 0);
    expect(await spentToday()).toBe(before);
    const hashes = [addressHash(secretKey, a), addressHash(secretKey, b), addressHash(secretKey, `${a}0`)];
    const removed = await fetch(
      `${url}/rest/v1/translate_address_days?address=in.(${hashes.map((hash) => `"${hash}"`).join(",")})`,
      { method: "DELETE", headers: { apikey: secretKey } },
    );
    expect(removed.status).toBe(204);
  });
});
