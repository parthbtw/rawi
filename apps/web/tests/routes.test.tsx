import { existsSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ResultsPage from "@/app/results/page";
import StagePage from "@/app/stage/page";
import StudyPage from "@/app/study/page";
import { SCREENS } from "@/lib/app/screens";

const appDir = join(__dirname, "..", "app");

afterEach(cleanup);

// Where each finished screen's page file lives.
const PAGE_FILES: Record<string, string> = {
  "/": "(app)/page.tsx",
  "/home": "(app)/home/page.tsx",
  "/clip": "(app)/clip/page.tsx",
  "/search": "(app)/search/page.tsx",
  "/more": "(app)/more/page.tsx",
  "/listen": "listen/page.tsx",
  "/card/new": "card/new/page.tsx",
  "/passport": "passport/page.tsx",
  "/majlis": "majlis/page.tsx",
  "/majlis/join": "majlis/join/page.tsx",
  "/majlis/new": "majlis/new/page.tsx",
  "/results": "results/page.tsx",
};

describe("app routes", () => {
  it.each([
    "(app)/page.tsx",
    "(app)/home/page.tsx",
    "(app)/clip/page.tsx",
    "(app)/story/[id]/page.tsx",
    "(app)/word/[id]/page.tsx",
    "(app)/search/page.tsx",
    "(app)/more/page.tsx",
    "listen/page.tsx",
    "stage/page.tsx",
    "study/page.tsx",
    "results/page.tsx",
  ])("has a page file for %s", (file) => {
    expect(existsSync(join(appDir, file))).toBe(true);
  });

  it("has a page for every screen marked finished", () => {
    for (const screen of Object.values(SCREENS)) {
      if (!screen.ready) continue;
      const file = PAGE_FILES[screen.href];
      expect(file, `no page file listed for ${screen.href}`).toBeDefined();
      expect(existsSync(join(appDir, file))).toBe(true);
    }
  });

  it.each([
    ["Stage", StagePage],
  ])("renders the %s placeholder with its heading", (title, Page) => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    expect(
      screen.getByRole("link", { name: "Back to home" }).getAttribute("href"),
    ).toBe("/");
  });

  it.each([
    ["Listener study", StudyPage],
    ["Results", ResultsPage],
  ])("renders the %s screen with its heading", (title, Page) => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
  });
});
