import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StoryNotFound from "@/app/(app)/story/[id]/not-found";
import WordNotFound from "@/app/(app)/word/[id]/not-found";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";

// A link to a word or a story that Rawi does not have opens Rawi's own page,
// in the app's language and with a way Home, in place of the framework's
// plain English 404 page (Parth's final brief, item 2j).

vi.mock("next/navigation", () => ({
  usePathname: () => "/word/no-such-word",
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe.each([
  ["English", "en", en],
  ["Arabic", "ar", ar],
] as const)("the not found pages in %s", (_name, lang, t) => {
  it("say a word is not in the glossary, under the screen's name, with Back and Home", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    render(
      <LanguageProvider>
        <WordNotFound />
      </LanguageProvider>,
    );
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.word.info);
    expect(screen.getByText(t.word.notFound)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.nav.home }).getAttribute("href")).toBe("/home");
    expect(screen.getByRole("button", { name: t.common.back })).toBeTruthy();
  });

  it("say a story is not here, under the screen's name, with Home", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    render(
      <LanguageProvider>
        <StoryNotFound />
      </LanguageProvider>,
    );
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.home.stories);
    expect(screen.getByText(t.player.notFound)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.nav.home }).getAttribute("href")).toBe("/home");
  });
});
