import { describe, expect, it } from "vitest";
import schema from "@rawi/glossary/schema";
import { GLOSSARY_TERMS, termById } from "@/lib/glossary/terms";
import {
  CATEGORY_IDS,
  STAMPS_SHOWN,
  newStamps,
  passportGroups,
  shortTransliteration,
} from "@/lib/passport/groups";
import type { Passport } from "@/lib/passport/store";

function heard(...ids: string[]): Passport {
  return {
    words: ids.map((id) => ({
      id,
      firstHeard: "2026-12-14T08:00:00.000Z",
      lastHeard: "2026-12-14T08:00:00.000Z",
      times: 1,
      sources: ["clip"],
    })),
  };
}

describe("passportGroups", () => {
  it("has the nine glossary categories in the schema's order", () => {
    expect(CATEGORY_IDS).toEqual(schema.$defs.term.properties.category.enum);
    expect(CATEGORY_IDS).toHaveLength(9);
  });

  it("lists every category with its total, even before any word is heard", () => {
    const groups = passportGroups(heard());
    expect(groups.map((group) => group.category)).toEqual(CATEGORY_IDS);
    expect(groups.every((group) => group.words.length === 0)).toBe(true);
    expect(groups.reduce((sum, group) => sum + group.total, 0)).toBe(GLOSSARY_TERMS.length);
  });

  it("puts each word in its category, in the order heard, with where and when", () => {
    const groups = passportGroups(heard("gahwa", "saqr", "dallah", "gone-from-the-glossary"));
    const food = groups.find((group) => group.category === "food_hospitality");
    expect(food?.words.map((word) => word.id)).toEqual(["gahwa", "dallah"]);
    expect(food?.words[0]).toMatchObject({
      term: "قهوة",
      transliteration: "gahwa",
      visit: { place: { id: "liwa" } },
    });
    expect(food?.words[0].visit.events[0].id).toBe("liwa-international-festival");
    expect(food?.words[0].connection).toBe(termById("gahwa")?.al_dhafra_connection);
    expect(food?.words[0].status).toBe(termById("gahwa")?.status);
    const falconry = groups.find((group) => group.category === "falconry");
    expect(falconry?.words.map((word) => word.id)).toEqual(["saqr"]);
    expect(groups.flatMap((group) => group.words)).toHaveLength(3);
  });
});

describe("shortTransliteration", () => {
  it("leaves out a note in brackets at the end", () => {
    expect(shortTransliteration("haqayiq (singular haqqa)")).toBe("haqayiq");
  });

  it("keeps a transliteration without a note as it is", () => {
    expect(shortTransliteration("gahwa")).toBe("gahwa");
    expect(shortTransliteration("al (old) word")).toBe("al (old) word");
  });

  it("leaves every glossary word something to say", () => {
    for (const term of GLOSSARY_TERMS) {
      const short = shortTransliteration(term.transliteration);
      expect(short.trim(), term.id).not.toBe("");
      expect(short.endsWith(")"), term.id).toBe(false);
    }
  });
});

function heardAt(...entries: [string, string][]): Passport {
  return {
    words: entries.map(([id, at]) => ({ id, firstHeard: at, lastHeard: at, times: 1, sources: ["clip"] })),
  };
}

describe("newStamps", () => {
  it("gives the words not seen before, in the order first heard", () => {
    const groups = passportGroups(
      heardAt(
        ["gahwa", "2026-12-14T09:00:00.000Z"],
        ["saqr", "2026-12-14T08:00:00.000Z"],
        ["dallah", "2026-12-14T10:00:00.000Z"],
      ),
    );
    expect(newStamps(groups, new Set()).map((stamp) => stamp.word.id)).toEqual(["saqr", "gahwa", "dallah"]);
    expect(newStamps(groups, new Set(["gahwa"])).map((stamp) => stamp.word.id)).toEqual(["saqr", "dallah"]);
    expect(newStamps(groups, new Set(["gahwa", "saqr", "dallah"]))).toEqual([]);
  });

  it("keeps only the latest few", () => {
    const ids = GLOSSARY_TERMS.slice(0, STAMPS_SHOWN + 2).map((term) => term.id);
    const groups = passportGroups(
      heardAt(...ids.map((id, index): [string, string] => [id, new Date(Date.UTC(2026, 11, 14, 8, index)).toISOString()])),
    );
    expect(newStamps(groups, new Set()).map((stamp) => stamp.word.id)).toEqual(ids.slice(2));
    expect(newStamps(groups, new Set(), 2).map((stamp) => stamp.word.id)).toEqual(ids.slice(-2));
  });
});

describe("stamp angles", () => {
  it("sets each stamp a little crooked, never like its neighbour", () => {
    const ids = GLOSSARY_TERMS.slice(0, 12).map((term) => term.id);
    const groups = passportGroups(
      heardAt(...ids.map((id, index): [string, string] => [id, new Date(Date.UTC(2026, 11, 14, 8, index)).toISOString()])),
    );
    const angles = newStamps(groups, new Set(), 12).map((stamp) => stamp.angle);
    expect(angles.every((angle) => angle !== 0 && Math.abs(angle) <= 4)).toBe(true);
    angles.slice(1).forEach((angle, index) => expect(angle).not.toBe(angles[index]));
  });

  it("keeps a stamp's angle when a newer word arrives and the oldest leaves the strip", () => {
    const ids = GLOSSARY_TERMS.slice(0, STAMPS_SHOWN + 1).map((term) => term.id);
    const at = (index: number) => new Date(Date.UTC(2026, 11, 14, 8, index)).toISOString();
    const before = newStamps(passportGroups(heardAt(...ids.slice(0, -1).map((id, index): [string, string] => [id, at(index)]))), new Set());
    const after = newStamps(passportGroups(heardAt(...ids.map((id, index): [string, string] => [id, at(index)]))), new Set());
    for (const stamp of after.slice(0, -1)) {
      expect(stamp.angle).toBe(before.find((earlier) => earlier.word.id === stamp.word.id)?.angle);
    }
  });
});
