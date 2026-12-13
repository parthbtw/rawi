import { describe, expect, it } from "vitest";
import { search } from "@/lib/app/search";

describe("search", () => {
  it("finds nothing for an empty query", () => {
    expect(search("   ")).toEqual({ words: [], stories: [], places: [] });
  });

  it("finds a word by its Latin letter name, best match first", () => {
    const { words } = search("mazayna");
    expect(words[0]?.id).toBe("mazayna");
  });

  it("finds a word by its Arabic spelling", () => {
    const { words } = search("مزاينة");
    expect(words.map((word) => word.id)).toContain("mazayna");
  });

  it("finds words by their meaning", () => {
    const { words } = search("camel");
    expect(words.length).toBeGreaterThan(5);
  });

  it("finds stories by title and by what is said in them", () => {
    expect(search("scholarship").stories.map((story) => story.id)).toContain("mixat-test-00564");
    expect(search("البشت").stories.map((story) => story.id)).toEqual(["heritage-2"]);
  });

  it("finds places in English and Arabic", () => {
    expect(search("liwa").places.map((place) => place.id)).toContain("liwa");
    expect(search("ليوا").places.map((place) => place.id)).toContain("liwa");
  });
});
