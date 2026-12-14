import { describe, expect, it } from "vitest";
import schema from "@rawi/glossary/schema";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { CATEGORY_IDS, passportGroups } from "@/lib/passport/groups";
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
    const falconry = groups.find((group) => group.category === "falconry");
    expect(falconry?.words.map((word) => word.id)).toEqual(["saqr"]);
    expect(groups.flatMap((group) => group.words)).toHaveLength(3);
  });
});
