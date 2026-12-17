import glossary from "@rawi/glossary";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClipScreen } from "@/components/app/ClipScreen";
import { HomeScreen } from "@/components/app/HomeScreen";
import { SearchResultsList } from "@/components/app/SearchResultsList";
import { WelcomeScreen } from "@/components/app/WelcomeScreen";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { STORIES } from "@/lib/stories";

// Welcome and Home as Parth asked on 14 December: Start listening opens
// Listen as soon as that screen is in, Home's action tiles follow the
// finished screens, and each story row shows its heritage word count in green
// under its length, as on the design's Home. Which screens are finished is
// set per test here; tests/app/screens.test.ts ties the real flags to the
// pages that are in.

const ready = vi.hoisted(() => ({}) as Record<string, boolean>);

vi.mock("@/lib/app/screens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app/screens")>();
  type Id = keyof typeof actual.SCREENS;
  const hrefOf = (id: Id): string | null => {
    const forced = ready[id];
    if (forced === undefined) return actual.hrefOf(id);
    return forced ? actual.SCREENS[id].href : null;
  };
  const firstReady = (...ids: Id[]): string => {
    for (const id of ids) {
      const href = hrefOf(id);
      if (href) return href;
    }
    return actual.SCREENS.home.href;
  };
  return { ...actual, hrefOf, firstReady };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/home",
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));

// The pill has its own tests (homePill.test.tsx). Here it stays out of the way.
vi.mock("@/components/app/HomePill", () => ({ HomePill: () => null }));

const OTHER_THREADS = ["listen", "majlis", "majlisJoin", "majlisStart", "voiceCardNew", "passport", "results"];

beforeEach(() => {
  for (const id of OTHER_THREADS) ready[id] = false;
});

afterEach(cleanup);

function inLanguage(node: React.ReactNode) {
  return render(<LanguageProvider>{node}</LanguageProvider>);
}

describe("Start listening on Welcome", () => {
  it("opens Home while Listen is not in, so the saved stories are one tap away", () => {
    inLanguage(<WelcomeScreen />);
    expect(screen.getByRole("link", { name: "Start listening" }).getAttribute("href")).toBe("/home");
  });

  it("opens Listen once Listen is in", () => {
    ready.listen = true;
    inLanguage(<WelcomeScreen />);
    expect(screen.getByRole("link", { name: "Start listening" }).getAttribute("href")).toBe("/listen");
  });

  it("shows Join a Majlis only once joining is in", () => {
    inLanguage(<WelcomeScreen />);
    expect(screen.queryByRole("link", { name: "Join a Majlis" })).toBeNull();
    cleanup();
    ready.majlisJoin = true;
    inLanguage(<WelcomeScreen />);
    expect(screen.getByRole("link", { name: "Join a Majlis" }).getAttribute("href")).toBe("/majlis/join");
  });
});

function tiles() {
  const row = screen.getByRole("navigation", { name: "Actions" });
  return within(row)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

describe("Home's action tiles", () => {
  it("show only finished screens: Clip and More before the others are in", () => {
    inLanguage(<HomeScreen />);
    expect(tiles()).toEqual([
      ["Clip", "/clip"],
      ["More", "/more"],
    ]);
  });

  it("grow to Listen, Clip, Majlis, Voice card and More once those screens are in", () => {
    ready.listen = true;
    ready.majlis = true;
    ready.voiceCardNew = true;
    inLanguage(<HomeScreen />);
    expect(tiles()).toEqual([
      ["Listen", "/listen"],
      ["Clip", "/clip"],
      ["Majlis", "/majlis"],
      ["Voice card", "/card/new"],
      ["More", "/more"],
    ]);
  });

  it("put Passport before More once it is in", () => {
    for (const id of OTHER_THREADS) ready[id] = true;
    inLanguage(<HomeScreen />);
    expect(tiles().map(([label]) => label)).toEqual(["Listen", "Clip", "Majlis", "Voice card", "Passport", "More"]);
  });
});

const withWords = STORIES.filter((story) => story.termIds.length > 0);
const withoutWords = STORIES.filter((story) => story.termIds.length === 0);

function storyRow(title: RegExp) {
  return screen.getByRole("link", { name: title });
}

describe("story rows", () => {
  it("are saved stories with and without heritage words", () => {
    // If this fails, the saved stories changed: pick the rows below again.
    expect(withWords.map((story) => [story.id, story.termIds.length])).toEqual([["heritage-2", 3]]);
    expect(withoutWords.length).toBe(4);
  });

  it("show the heritage word count in green under the length, apart from the title", () => {
    inLanguage(<HomeScreen />);
    const row = storyRow(/A wedding, lunch and the fish market/);
    const count = within(row).getByText("3 heritage words");
    // The design's green count: the row's detail, which only the right column has.
    expect(count.className).toMatch(/detail/);
    expect(count.parentElement?.className).toMatch(/end/);
    expect(count.previousElementSibling?.textContent).toBe("0:10");
    expect(within(row).getByText("Saved captions").textContent).toBe("Saved captions");
  });

  it("show no count for a story without heritage words", () => {
    inLanguage(<HomeScreen />);
    const row = storyRow(/They got a full scholarship/);
    expect(within(row).queryByText(/heritage word/)).toBeNull();
    expect(within(row).getByText("0:11")).toBeTruthy();
  });

  it("count in Arabic too", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    try {
      inLanguage(<HomeScreen />);
      // The row wears the Arabic sample title, and its count sits inside it.
      const row = storyRow(/عرس وغداء وسوق السمك/);
      const count = within(row).getByText("3 كلمات تراثية");
      expect(count.className).toMatch(/detail/);
    } finally {
      window.localStorage.removeItem(LANG_STORAGE_KEY);
    }
  });

  it("look the same on Clip and in search results", () => {
    inLanguage(<ClipScreen asrUrl={null} />);
    expect(within(storyRow(/A wedding, lunch and the fish market/)).getByText("3 heritage words").className).toMatch(
      /detail/,
    );
    cleanup();
    inLanguage(<SearchResultsList query="wedding" titleId="results" onWord={() => {}} onPlace={() => {}} />);
    expect(within(storyRow(/A wedding, lunch and the fish market/)).getByText("3 heritage words").className).toMatch(
      /detail/,
    );
  });
});

describe("a word opened from Home", () => {
  it("names its sheet in Arabic script on an Arabic page", () => {
    const mazayna = glossary.terms.find((term) => term.id === "mazayna");
    if (!mazayna) throw new Error("the glossary has no mazayna entry");
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    try {
      inLanguage(<HomeScreen />);
      fireEvent.click(screen.getAllByRole("tab")[0]);
      fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${mazayna.term}`) })[0]);
      expect(screen.getByRole("dialog", { name: mazayna.term })).toBeTruthy();
    } finally {
      window.localStorage.removeItem(LANG_STORAGE_KEY);
    }
  });
});

describe("Home's big number", () => {
  it("says under it what it counts on each tab, and is read aloud with those words", () => {
    const { container } = inLanguage(<HomeScreen />);
    const said = () => container.querySelector('[class*="counted"]');
    // Stories is the open tab at first.
    expect(said()?.textContent).toBe("stories to listen to");
    expect(said()?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText(`${STORIES.length} stories to listen to`)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("tab")[0]);
    expect(said()?.textContent).toBe("heritage words explained");
    fireEvent.click(screen.getAllByRole("tab")[2]);
    expect(said()?.textContent).toBe("places in Al Dhafra");
  });

  it("says it in Arabic too", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    try {
      const { container } = inLanguage(<HomeScreen />);
      expect(container.querySelector('[class*="counted"]')?.textContent).toBe("قصص للاستماع");
    } finally {
      window.localStorage.removeItem(LANG_STORAGE_KEY);
    }
  });
});

// Parth, 17 December: the phrase of the day goes after the stories, so the
// first story stays on the first screen in Safari on an iPhone.
describe("the phrase of the day on Home", () => {
  function phraseFollowsPanel() {
    const panel = screen.getByRole("tabpanel");
    const phrase = screen.getByTestId("daily-word");
    expect(panel.contains(phrase)).toBe(false);
    expect(panel.compareDocumentPosition(phrase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    return phrase;
  }

  it("comes after the tab's list on every tab, and goes while searching", () => {
    inLanguage(<HomeScreen />);
    // Stories is the open tab at first: the phrase comes after the last story.
    const phrase = phraseFollowsPanel();
    const lastStory = screen.getAllByRole("link", { name: /Saved captions/ }).at(-1);
    expect(lastStory && lastStory.compareDocumentPosition(phrase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getAllByRole("tab")[0]);
    phraseFollowsPanel();
    fireEvent.click(screen.getAllByRole("tab")[2]);
    phraseFollowsPanel();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bisht" } });
    expect(screen.queryByTestId("daily-word")).toBeNull();
  });
});
