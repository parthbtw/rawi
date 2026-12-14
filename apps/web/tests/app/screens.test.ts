import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { firstReady, hrefOf, SCREENS, storyHref, wordHref } from "@/lib/app/screens";

const appDir = join(__dirname, "..", "..", "app");

/** Every page file under app/, by the address it serves. Route groups such as (app) add nothing to it. */
function pagesByAddress(): Map<string, string> {
  const pages = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "page.tsx") {
        const segments = relative(appDir, dir)
          .split(sep)
          .filter((segment) => segment !== "" && !/^\(.*\)$/.test(segment));
        pages.set(`/${segments.join("/")}`, path);
      }
    }
  };
  walk(appDir);
  return pages;
}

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

describe("a screen turns on with its page", () => {
  // Welcome, Home, the menu and the pill link to a screen only while it is
  // ready. So the flag flips in the same pull request that brings the screen
  // in, whichever of the two reaches main first: from that build on, Start
  // listening opens Listen and Home shows the new tile. A placeholder page is
  // not a finished screen.
  const pages = pagesByAddress();

  it("finds the pages of the finished screens", () => {
    expect(pages.get("/")).toMatch(/[\\/]\(app\)[\\/]page\.tsx$/);
    expect(pages.get("/home")).toBeDefined();
    expect(pages.has("/story/[id]")).toBe(true);
  });

  it.each(Object.entries(SCREENS))("%s is ready exactly when its page is in", (id, screen) => {
    const file = pages.get(screen.href);
    const inPlace = file !== undefined && !readFileSync(file, "utf8").includes("@/components/Placeholder");
    const fix = inPlace
      ? `${screen.href} is in: set ${id} to ready: true in lib/app/screens.ts`
      : `${screen.href} has no finished page yet: keep ${id} at ready: false in lib/app/screens.ts`;
    expect(screen.ready, fix).toBe(inPlace);
  });
});
