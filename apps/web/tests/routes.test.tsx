import { existsSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Home from "@/app/page";
import ClipPage from "@/app/clip/page";
import ListenPage from "@/app/listen/page";
import ResultsPage from "@/app/results/page";
import StagePage from "@/app/stage/page";
import StudyPage from "@/app/study/page";
import { APP_ROUTES } from "@/lib/routes";

const appDir = join(__dirname, "..", "app");

afterEach(cleanup);

describe("app routes", () => {
  it("lists the six screens from the plan", () => {
    expect(APP_ROUTES.map((route) => route.href)).toEqual([
      "/listen",
      "/clip",
      "/story/example",
      "/stage",
      "/study",
      "/results",
    ]);
  });

  it.each([
    "listen/page.tsx",
    "clip/page.tsx",
    "story/[id]/page.tsx",
    "stage/page.tsx",
    "study/page.tsx",
    "results/page.tsx",
  ])("has a page file for %s", (file) => {
    expect(existsSync(join(appDir, file))).toBe(true);
  });

  it("links to every screen from the home page", () => {
    render(<Home />);
    for (const route of APP_ROUTES) {
      const link = screen.getByRole("link", { name: route.label });
      expect(link.getAttribute("href")).toBe(route.href);
    }
  });

  it.each([
    ["Listen", ListenPage],
    ["Clip", ClipPage],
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
