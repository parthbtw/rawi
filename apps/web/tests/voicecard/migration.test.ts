// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_CARDS_PER_DAY, MAX_CARDS_STORED } from "@/lib/voicecard/limits";
import { CARDS_FULL_CODE } from "@/lib/voicecard/store";

// The database checks the caps on new cards itself (see the cards
// migration), so its numbers and its error code must match the web app's.
const migration = readFileSync(
  join(
    __dirname,
    "..",
    "..",
    "..",
    "..",
    "supabase",
    "migrations",
    "20261214010000_cards_voice_cards.sql",
  ),
  "utf8",
);

function constant(name: string): number {
  const match = migration.match(new RegExp(`\\b${name} constant integer := (\\d+);`));
  return match === null ? Number.NaN : Number(match[1]);
}

describe("the cards migration", () => {
  it("caps new cards with the numbers in limits.ts", () => {
    expect(constant("max_per_day")).toBe(MAX_CARDS_PER_DAY);
    expect(constant("max_stored")).toBe(MAX_CARDS_STORED);
  });

  it("refuses a card past the caps with the code the card store looks for", () => {
    expect(migration).toContain(`errcode = '${CARDS_FULL_CODE}'`);
    expect(migration).toMatch(
      /create trigger voice_cards_within_limits\s+before insert on public\.voice_cards/,
    );
  });
});
