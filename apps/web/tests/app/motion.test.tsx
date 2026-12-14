import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MoreScreen } from "@/components/app/MoreScreen";
import { SearchResultsList } from "@/components/app/SearchResultsList";
import { storyMorphName } from "@/components/app/StoryScreen";
import { READING_LANG_KEY } from "@/lib/app/settings";
import { storyHref } from "@/lib/app/screens";
import { LanguageProvider } from "@/i18n/LanguageProvider";

// The shared motion of the app screens: a story row in the search results
// carries the same shared element name as its player's header, and a change
// of reading language crossfades in place. The real Morph leaves nothing in
// the page until a navigation runs, so a stand-in marks where it wraps.
// With hold set, the stand-in keeps the change for later, as a browser
// does until it has captured the page before the crossfade.
const swaps = vi.hoisted(() => ({ count: 0, hold: false, held: null as (() => void) | null }));

vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return {
    ...actual,
    Morph: ({ name, children }: { name: string; children: ReactNode }) => (
      <div data-morph={name}>{children}</div>
    ),
    swapInPlace: (change: () => void) => {
      swaps.count += 1;
      if (swaps.hold) swaps.held = change;
      else change();
    },
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/more",
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  swaps.count = 0;
  swaps.hold = false;
  swaps.held = null;
  window.localStorage.clear();
});

describe("search results", () => {
  it("wrap each story row in the shared element its player's header uses", () => {
    render(
      <LanguageProvider>
        <SearchResultsList query="wedding" titleId="results" onWord={() => {}} onPlace={() => {}} />
      </LanguageProvider>,
    );
    const link = screen.getByRole("link", { name: /A wedding, lunch and the fish market/ });
    expect(link.getAttribute("href")).toBe(storyHref("heritage-2"));
    const morph = link.closest("[data-morph]");
    expect(morph?.getAttribute("data-morph")).toBe(storyMorphName("heritage-2"));
    expect(storyMorphName("heritage-2")).toBe("story-heritage-2");
  });

  it("use each story's name once, so the browser knows which row to open", () => {
    render(
      <LanguageProvider>
        <SearchResultsList query="scholarship" titleId="results" onWord={() => {}} onPlace={() => {}} />
      </LanguageProvider>,
    );
    const names = Array.from(document.querySelectorAll("[data-morph]")).map((el) => el.getAttribute("data-morph"));
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^story-/);
  });
});

describe("the reading language on More", () => {
  it("changes in place with one crossfade and is kept", () => {
    render(
      <LanguageProvider>
        <MoreScreen />
      </LanguageProvider>,
    );
    const group = screen.getByRole("radiogroup", { name: "Reading language" });
    fireEvent.click(within(group).getByRole("radio", { name: "Arabic only" }));
    expect(swaps.count).toBe(1);
    expect(window.localStorage.getItem(READING_LANG_KEY)).toBe("ar");
    expect(within(group).getByRole("radio", { name: "Arabic only" }).getAttribute("aria-checked")).toBe("true");
  });

  it("is kept at once, before the crossfade redraws it", () => {
    swaps.hold = true;
    render(
      <LanguageProvider>
        <MoreScreen />
      </LanguageProvider>,
    );
    const group = screen.getByRole("radiogroup", { name: "Reading language" });
    const arabicOnly = within(group).getByRole("radio", { name: "Arabic only" });
    fireEvent.click(arabicOnly);
    // Leaving the page now keeps the choice, though the screen has not
    // redrawn yet.
    expect(window.localStorage.getItem(READING_LANG_KEY)).toBe("ar");
    expect(arabicOnly.getAttribute("aria-checked")).toBe("false");
    act(() => swaps.held?.());
    expect(arabicOnly.getAttribute("aria-checked")).toBe("true");
  });

  it("leaves the app language to its own switch", () => {
    render(
      <LanguageProvider>
        <MoreScreen />
      </LanguageProvider>,
    );
    const group = screen.getByRole("radiogroup", { name: "App language" });
    fireEvent.click(within(group).getByRole("radio", { name: "العربية" }));
    // The language provider makes its own crossfade; More adds none.
    expect(swaps.count).toBe(0);
  });
});
