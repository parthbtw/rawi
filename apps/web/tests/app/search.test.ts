import { describe, expect, it } from "vitest";
import { search } from "@/lib/app/search";
import { ar } from "@/i18n/strings.ar";

describe("search", () => {
  it("finds nothing for an empty query", () => {
    expect(search("   ")).toEqual({ words: [], stories: [], places: [] });
  });

  const ids = (query: string) => search(query).words.map((word) => word.id);

  it("finds a word by its Latin letter name, best match first", () => {
    const { words } = search("mazayna");
    expect(words[0]?.id).toBe("mazayna");
  });

  it("ranks an exact name first, then names that start with it, then names that hold it", () => {
    // Latin letters: exact, then the longer names that start with it.
    expect(ids("saqr")).toEqual(["saqr", "saqr-hurr"]);
    // A name that starts with it comes before names that hold it inside.
    expect(ids("aba")).toEqual(["abaya", "laban-hamidh", "shir-nabati"]);
    // Names come before words whose meaning starts with the query.
    expect(ids("mazayna").slice(0, 4)).toEqual(["mazayna", "mazayna-al-rutab", "mazayna-al-suqoor", "asayel"]);
    // Arabic: رطب is its own word, starts another's spelling and sits inside two more.
    expect(ids("رطب")).toEqual(["rutab", "khalas", "mahrajan-liwa-lil-rutab", "mazayna-al-rutab"]);
  });

  it("finds a word by its Arabic spelling", () => {
    const { words } = search("مزاينة");
    expect(words.map((word) => word.id)).toContain("mazayna");
  });

  it("finds words by their meaning, only where a word of it starts with the query", () => {
    const { words } = search("camel");
    expect(words.length).toBeGreaterThan(5);
    // "art" starts a word in these meanings, and sits inside others
    // ("party", "start"), which must not match.
    expect(ids("art")).toEqual(["khoos", "razfa", "saqara"]);
  });

  it("ignores accents and capitals in Latin letters", () => {
    expect(ids("Mazāyna")).toEqual(ids("mazayna"));
    expect(ids("MAZAYNA")).toEqual(ids("mazayna"));
  });

  it("finds stories by title and by what is said in them", () => {
    expect(search("scholarship").stories.map((story) => story.id)).toContain("mixat-test-00564");
    expect(search("البشت").stories.map((story) => story.id)).toEqual(["heritage-2"]);
    // Only the English lines of the first say "dirham"; the second has it in its title too.
    expect(search("dirham").stories.map((story) => story.id)).toEqual(["mixat-test-00564", "mixat-test-00565"]);
    // A title in the reading language counts as well.
    expect(search("wedding").stories.map((story) => story.id)).toEqual(["heritage-2"]);
    expect(search("zzzz", { "heritage-2": "zzzz story" }).stories.map((story) => story.id)).toEqual(["heritage-2"]);
  });

  it("finds a story by the Arabic title an Arabic page shows", () => {
    const titles: Record<string, string> = ar.sampleTitles;
    for (const [id, title] of Object.entries(titles)) {
      expect(search(title, titles).stories.map((story) => story.id), title).toContain(id);
    }
    // No caption line of the wedding story says its title; part of it is enough.
    expect(search("وسوق السمك", titles).stories.map((story) => story.id)).toEqual(["heritage-2"]);
    // The title is compared after the same normalisation as the captions.
    expect(search("منحه كامله", titles).stories.map((story) => story.id)).toContain("mixat-test-00564");
  });

  it("finds places in English and Arabic", () => {
    expect(search("liwa").places.map((place) => place.id)).toContain("liwa");
    expect(search("ليوا").places.map((place) => place.id)).toContain("liwa");
  });
});
