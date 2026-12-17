// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONSENT_VERSIONS } from "@/lib/voicecard/consent";
import {
  CARD_CREATIONS_TABLE,
  MAX_CARDS_PER_DAY,
  MAX_CARDS_STORED,
  MAX_OFFER_CHARS,
} from "@/lib/voicecard/limits";
import { CARDS_FULL_CODE } from "@/lib/voicecard/store";
import { CARD_KINDS } from "@/lib/voicecard/types";

// The database checks the caps on new cards itself (see the cards
// migration), so its numbers and its error code must match the web app's.
function readMigration(name: string): string {
  return readFileSync(join(__dirname, "..", "..", "..", "..", "supabase", "migrations", name), "utf8");
}

const migration = readMigration("20261214010000_cards_voice_cards.sql");
const stallMigration = readMigration("20261217220000_cards_stall.sql");

function constant(name: string): number {
  const match = migration.match(new RegExp(`\\b${name} constant integer := (\\d+);`));
  return match === null ? Number.NaN : Number(match[1]);
}

describe("the cards migration", () => {
  it("caps new cards with the numbers in limits.ts", () => {
    expect(constant("max_per_day")).toBe(MAX_CARDS_PER_DAY);
    expect(constant("max_stored")).toBe(MAX_CARDS_STORED);
  });

  it("keeps the times of new cards in the table the card store counts", () => {
    expect(migration).toContain(`create table public.${CARD_CREATIONS_TABLE} (`);
    expect(migration).toContain(`insert into public.${CARD_CREATIONS_TABLE} default values;`);
  });

  it("refuses a card past the caps with the code the card store looks for", () => {
    expect(migration).toContain(`errcode = '${CARDS_FULL_CODE}'`);
    expect(migration).toMatch(
      /create trigger voice_cards_within_limits\s+before insert on public\.voice_cards/,
    );
  });
});

describe("the stall cards migration", () => {
  it("allows the kinds of card the web app knows, with person as the default", () => {
    const kinds = CARD_KINDS.map((kind) => `'${kind}'`).join(", ");
    expect(stallMigration).toContain(`check (kind in (${kinds}))`);
    expect(stallMigration).toContain("add column kind text not null default 'person'");
  });

  it("caps what a stall sells at the length in limits.ts", () => {
    expect(stallMigration).toContain(
      `check (offer is null or char_length(btrim(offer)) between 1 and ${MAX_OFFER_CHARS})`,
    );
  });

  it("only adds: no drop, rename, delete or change of existing rows", () => {
    const statements = stallMigration.replace(/--.*$/gm, "");
    expect(statements).not.toMatch(/\b(drop|rename|delete|truncate|update|alter column)\b/i);
    expect(statements.match(/\balter table\b/gi)).toHaveLength(1);
  });

  it("stores every consent version the web app sends", () => {
    const check = migration.match(/check \(consent_version ~ '([^']+)'\)/);
    expect(check).not.toBeNull();
    const pattern = new RegExp(check?.[1] ?? "^$");
    for (const version of CONSENT_VERSIONS) expect(version).toMatch(pattern);
  });
});
