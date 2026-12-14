import { describe, expect, it } from "vitest";
import { firstReady, hrefOf, SCREENS, storyHref, wordHref } from "@/lib/app/screens";

describe("screen list", () => {
  it("gives an address only for finished screens", () => {
    for (const [id, screen] of Object.entries(SCREENS)) {
      expect(hrefOf(id as keyof typeof SCREENS)).toBe(screen.ready ? screen.href : null);
    }
  });

  it("leads to the first finished screen, and Home when none is", () => {
    expect(firstReady("home")).toBe("/home");
    const unfinished = (Object.keys(SCREENS) as (keyof typeof SCREENS)[]).filter((id) => !SCREENS[id].ready);
    expect(firstReady(...unfinished)).toBe("/home");
    if (unfinished.length > 0) expect(firstReady(unfinished[0], "clip")).toBe("/clip");
  });

  it("builds story and word addresses", () => {
    expect(storyHref("heritage-2")).toBe("/story/heritage-2");
    expect(storyHref("a story/?x")).toBe("/story/a%20story%2F%3Fx");
    expect(wordHref("halib al-ibl")).toBe("/word/halib%20al-ibl");
  });
});
