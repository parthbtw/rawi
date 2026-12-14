// @vitest-environment node
import { describe, expect, it } from "vitest";
import { databaseDayBudget, uaeDay } from "@/lib/translate/dayBudget";

// The day's spending cap against Supabase's own Postgres and PostgREST
// running locally in Docker, with the translate_days migration applied. It
// runs only when these are set, and only against a local address:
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

async function spentToday(): Promise<number> {
  const response = await fetch(
    `${url}/rest/v1/translate_days?select=spent_micro_usd&day=eq.${uaeDay(Date.now())}`,
    { headers: { apikey: secretKey, Accept: "application/json" } },
  );
  expect(response.status).toBe(200);
  const rows = (await response.json()) as { spent_micro_usd: number }[];
  return rows[0]?.spent_micro_usd ?? 0;
}

describe.skipIf(!(isLocal && secretKey))("the day's spending cap on a local Supabase stack", () => {
  it("reserves, refuses past the cap, settles, and keeps visitors out", async () => {
    const before = await spentToday();
    // A cap 1,000 above what is already spent today.
    const budget = databaseDayBudget({ url, secretKey, capMicroUsd: before + 1_000 });

    const first = await budget.reserve(600);
    expect(first).toEqual({ ok: true, day: uaeDay(Date.now()) });
    const refused = await budget.reserve(500);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(24 * 60 * 60);
    }
    expect(await spentToday()).toBe(before + 600);

    // The call cost 100, so 500 fit now.
    if (!first.ok) throw new Error("not reserved");
    await budget.settle(first.day, 600, 100);
    expect(await spentToday()).toBe(before + 100);
    const second = await budget.reserve(500);
    expect(second.ok).toBe(true);

    // A visitor's key can neither call the functions nor read the table.
    const calls: [string, Record<string, unknown>][] = [
      ["translate_reserve", { p_amount: 1, p_day_cap: 1_000_000 }],
      ["translate_settle", { p_day: first.day, p_reserved: 1_000_000, p_actual: 0 }],
    ];
    for (const [name, args] of calls) {
      const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: publishableKey, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      expect(response.status).toBe(401);
    }
    const read = await fetch(`${url}/rest/v1/translate_days?select=*`, {
      headers: { apikey: publishableKey },
    });
    expect(read.status).toBe(401);

    // Back to where it was.
    await budget.settle(first.day, 100, 0);
    await budget.settle(first.day, 500, 0);
    expect(await spentToday()).toBe(before);
  });
});
