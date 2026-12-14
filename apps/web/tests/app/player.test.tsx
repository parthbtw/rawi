import glossary from "@rawi/glossary";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CaptionPlayer } from "@/components/app/CaptionPlayer";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";

// The heritage words under a caption line are named in the page's language:
// Latin letters on an English page, Arabic script on an Arabic one, as Home
// and Search list them. The word's sheet takes the same name.

vi.mock("next/navigation", () => ({
  usePathname: () => "/story/heritage-2",
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function term(id: string) {
  const found = glossary.terms.find((entry) => entry.id === id);
  if (!found) throw new Error(`the glossary has no ${id} entry`);
  return found;
}

const majlis = term("majlis");
const gahwa = term("gahwa");

function renderPlayer() {
  render(
    <LanguageProvider>
      <CaptionPlayer
        title="A test"
        kicker="Saved captions"
        audioUrl={null}
        audioState="loading"
        envelope={null}
        segments={[{ id: 0, start: 0, end: 4, text: `جلسنا في ال${majlis.term} وشربنا ال${gahwa.term}` }]}
        translations={{}}
        source="story"
      />
    </LanguageProvider>,
  );
}

describe("heritage words under a caption line", () => {
  it("are in Latin letters on an English page", () => {
    renderPlayer();
    expect(screen.getByTestId("term-chips").textContent).toBe(
      `Heritage terms: ${majlis.transliteration}, ${gahwa.transliteration}`,
    );
    for (const chip of screen.getAllByTestId("term-chip")) expect(chip.hasAttribute("lang")).toBe(false);
  });

  it("are in Arabic script, with an Arabic comma, on an Arabic page", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    renderPlayer();
    expect(screen.getByTestId("term-chips").textContent).toBe(`كلمات تراثية: ${majlis.term}، ${gahwa.term}`);
    for (const chip of screen.getAllByTestId("term-chip")) expect(chip.getAttribute("lang")).toBe("ar");
  });

  it("open a sheet named the same way", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    renderPlayer();
    fireEvent.click(screen.getAllByTestId("term-chip")[0]);
    expect(screen.getByRole("dialog", { name: majlis.term })).toBeTruthy();
  });
});
