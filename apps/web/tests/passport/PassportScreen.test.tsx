import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PassportLayout from "@/app/passport/layout";
import { PassportScreen } from "@/app/passport/PassportScreen";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { resetNavigationForTests, useNoteNavigation } from "@/lib/app/navigation";
import { firstReady } from "@/lib/app/screens";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import arabicFile from "@rawi/glossary/explanations-ar";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { makePicture } from "@/lib/passport/picture";
import { sharePicture } from "@/lib/passport/sharePicture";
import {
  STORAGE_KEY,
  collect,
  getPassport,
  getSeenIds,
  markSeen,
  resetPassportCacheForTests,
} from "@/lib/passport/store";

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
const location = vi.hoisted(() => ({ path: "/passport" }));
vi.mock("next/navigation", () => ({ usePathname: () => location.path, useRouter: () => router }));
// jsdom cannot draw or share; the picture and the share sheet have their own
// tests.
vi.mock("@/lib/passport/picture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/passport/picture")>()),
  makePicture: vi.fn(),
}));
vi.mock("@/lib/passport/sharePicture", () => ({ sharePicture: vi.fn() }));

const PICTURE = new Blob(["picture"], { type: "image/png" });
const TOTAL = GLOSSARY_TERMS.length;

// Heard on the morning of 14 December, a minute apart, in the order given.
function heard(...ids: string[]) {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      version: 1,
      words: ids.map((id, index) => {
        const at = new Date(Date.UTC(2026, 11, 14, 8, index)).toISOString();
        return { id, firstHeard: at, lastHeard: at, times: 1, sources: ["clip", "majlis"] };
      }),
    }),
  );
  resetPassportCacheForTests();
}

function renderPassport(lang: "en" | "ar" = "en") {
  window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  return render(
    <LanguageProvider>
      <PassportScreen />
    </LanguageProvider>,
  );
}

const NEW_STAMPS = { en: "New since your last visit", ar: "جديد منذ زيارتك الأخيرة" };

// A word's row in the category lists, not its stamp.
function wordRow(name: RegExp) {
  const rows = screen
    .getAllByRole("button", { name })
    .filter((button) => !button.closest("section[aria-labelledby='passport-new-stamps']"));
  expect(rows).toHaveLength(1);
  return rows[0];
}

function stampNames(lang: "en" | "ar" = "en"): string[] {
  const strip = screen.queryByRole("region", { name: NEW_STAMPS[lang] });
  return strip ? within(strip).getAllByRole("button").map((button) => button.textContent ?? "") : [];
}

// A closing sheet stays on screen until its animation ends; jsdom runs none.
// Without AnimationEvent, as in jsdom, React listens for the prefixed name.
function finishClosing(dialog: HTMLElement) {
  for (const type of ["animationend", "webkitAnimationEnd"]) {
    fireEvent(dialog, new Event(type, { bubbles: true }));
  }
}

// Another screen of the app, as the app layout notes it.
function OtherScreen() {
  useNoteNavigation();
  return null;
}

beforeEach(() => {
  window.localStorage.clear();
  resetPassportCacheForTests();
  resetNavigationForTests();
  location.path = "/passport";
  router.push.mockReset();
  router.back.mockReset();
  vi.mocked(makePicture).mockResolvedValue(PICTURE);
  vi.mocked(sharePicture).mockResolvedValue("shared");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(makePicture).mockReset();
  vi.mocked(sharePicture).mockReset();
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("dir");
});

describe("the Word passport screen", () => {
  it("starts empty, with a way to find words and every category still to find", () => {
    renderPassport();
    expect(screen.getByRole("heading", { level: 1, name: "Word passport" })).toBeTruthy();
    expect(screen.getByText(`0 of ${TOTAL} heritage words`)).toBeTruthy();
    expect(screen.getByText("Your passport is empty")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Try a clip" }).getAttribute("href")).toBe("/clip");
    expect(screen.getByText("Still to find")).toBeTruthy();
    for (const name of Object.values(en.categories)) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    expect(screen.getByText("0 of 23")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share my passport" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Empty my passport" })).toBeNull();
    expect(screen.getByText("No account. Your words never leave this phone.")).toBeTruthy();
    expect(makePicture).not.toHaveBeenCalled();
  });

  it("links its pill to Home, the first finished way to record and More", () => {
    renderPassport();
    const pill = screen.getByRole("navigation", { name: "Main" });
    const hrefs = within(pill)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/home", firstReady("listen", "clip"), "/more"]);
  });

  it("goes Home from Back when the passport was opened from a link", () => {
    renderPassport();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(router.push).toHaveBeenCalledWith("/home");
    expect(router.back).not.toHaveBeenCalled();
  });

  it("goes back the way the visitor came, as its layout notes the screens", () => {
    location.path = "/home";
    render(<OtherScreen />);
    cleanup();
    location.path = "/passport";
    window.localStorage.setItem(LANG_STORAGE_KEY, "en");
    render(
      <LanguageProvider>
        <PassportLayout>
          <PassportScreen />
        </PassportLayout>
      </LanguageProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("groups heard words by category, with where and when to come back", () => {
    heard("gahwa", "saqr", "dallah");
    renderPassport();
    expect(screen.getByText(`3 of ${TOTAL} heritage words`)).toBeTruthy();
    expect(screen.queryByText("Your passport is empty")).toBeNull();
    expect(screen.getByText("Food and hospitality · 2 of 20")).toBeTruthy();
    expect(screen.getByText("Falconry · 1 of 11")).toBeTruthy();
    const gahwa = wordRow(/^Gahwa/);
    expect(gahwa.textContent).toContain("Liwa · December and January");
    expect(gahwa.textContent).toContain("قهوة");
    expect(wordRow(/^Saqr/).textContent).toContain("Madinat Zayed · December and January");
    // The two heard categories leave the list of those still to find.
    const stillToFind = screen.getByText("Still to find").parentElement as HTMLElement;
    expect(within(stillToFind).queryByText("Falconry")).toBeNull();
    expect(within(stillToFind).getByText("Crafts")).toBeTruthy();
    expect(within(stillToFind).getAllByRole("listitem")).toHaveLength(7);
  });

  it("opens a word in full, with its place, time of year, event page and source", () => {
    heard("haqayiq");
    renderPassport();
    fireEvent.click(wordRow(/^Haqayiq/));
    const sheet = screen.getByRole("dialog", { name: "حقايق" });
    expect(within(sheet).getByRole("heading", { level: 2 }).textContent).toBe("حقايق");
    expect(within(sheet).getByText("haqayiq (singular haqqa)")).toBeTruthy();
    expect(within(sheet).getByText("Madinat Zayed")).toBeTruthy();
    expect(within(sheet).getByText("December and January")).toBeTruthy();
    const event = within(sheet).getByRole("link", { name: "Al Dhafra Festival in Madinat Zayed" });
    expect(event.getAttribute("href")).toMatch(/^https:\/\/www\.mediaoffice\.abudhabi\/en\//);
    expect(within(sheet).getByText("Abu Dhabi Media Office")).toBeTruthy();
    expect(within(sheet).getByText("Heard once · First heard 14 December · Heard in Clip and Majlis")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    // The word stays in the sheet while it slides away.
    expect(within(sheet).getByRole("heading", { level: 2 }).textContent).toBe("حقايق");
    finishClosing(sheet);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives no time of year to a word without a dated event", () => {
    heard("ghaf");
    renderPassport();
    expect(wordRow(/^Ghaf/).textContent).toContain("Madinat Zayed");
    expect(wordRow(/^Ghaf/).textContent).not.toContain("·");
    fireEvent.click(wordRow(/^Ghaf/));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("No dated event yet")).toBeTruthy();
    expect(within(sheet).queryByRole("link")).toBeNull();
    expect(within(sheet).queryByText("Source")).toBeNull();
  });

  it("says when a word's explanation is still being checked", () => {
    heard("kandura", "gahwa");
    renderPassport();
    fireEvent.click(wordRow(/^Kandura/));
    expect(within(screen.getByRole("dialog")).getByText("This explanation is still being checked.")).toBeTruthy();
  });

  it("empties the passport only after the visitor confirms", () => {
    heard("gahwa");
    renderPassport();
    fireEvent.click(screen.getByRole("button", { name: "Empty my passport" }));
    let sheet = screen.getByRole("dialog", { name: "Empty my passport" });
    expect(within(sheet).getByText(en.passport.clear.confirm)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep my words" }));
    finishClosing(sheet);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getPassport().words).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Empty my passport" }));
    sheet = screen.getByRole("dialog", { name: "Empty my passport" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Empty it" }));
    expect(getPassport().words).toHaveLength(0);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(screen.getByText("Your passport is empty")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Empty my passport" })).toBeNull();
    finishClosing(sheet);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("warns when this browser will not keep the words", () => {
    heard("gahwa");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    render(
      <LanguageProvider>
        <PassportScreen />
      </LanguageProvider>,
    );
    expect(screen.getByText(en.passport.notSaved)).toBeTruthy();
    expect(wordRow(/^Gahwa/)).toBeTruthy();
  });
});

describe("sharing the passport", () => {
  it("makes the picture once, then shares it with the link", async () => {
    heard("gahwa", "saqr", "dallah");
    renderPassport();
    const button = screen.getByRole("button", { name: "Share my passport" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(makePicture).toHaveBeenCalledTimes(1);
    expect(vi.mocked(makePicture).mock.calls[0][0]).toEqual({
      dir: "ltr",
      title: "My Word passport",
      count: "3",
      countLine: `of ${TOTAL} heritage words`,
      more: null,
      // By category, as on the screen: falconry comes before food.
      words: [
        { term: "صقر", transliteration: "saqr" },
        { term: "قهوة", transliteration: "gahwa" },
        { term: "الدلة", transliteration: "al-dallah" },
      ],
      link: "rawi-captions.vercel.app",
    });

    vi.mocked(sharePicture).mockResolvedValue("saved");
    fireEvent.click(button);
    expect(await screen.findByText(en.passport.share.savedInstead)).toBeTruthy();
    expect(sharePicture).toHaveBeenCalledWith(PICTURE, {
      fileName: "rawi-word-passport.png",
      title: "My Word passport",
      text: "I collected 3 Al Dhafra heritage words with Rawi. https://rawi-captions.vercel.app",
    });
    expect(makePicture).toHaveBeenCalledTimes(1);
  });

  it("shows eight words on the picture and counts the rest", async () => {
    const ids = GLOSSARY_TERMS.slice(0, 11).map((term) => term.id);
    heard(...ids);
    renderPassport();
    await waitFor(() => expect(makePicture).toHaveBeenCalled());
    const text = vi.mocked(makePicture).mock.calls[0][0];
    expect(text.words).toHaveLength(8);
    expect(text.more).toBe("and 3 more");
    expect(text.count).toBe("11");
  });

  it("says nothing more when the visitor closes the share sheet", async () => {
    heard("gahwa");
    vi.mocked(sharePicture).mockResolvedValue("cancelled");
    renderPassport();
    const button = screen.getByRole("button", { name: "Share my passport" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(sharePicture).toHaveBeenCalled());
    expect(screen.getByRole("status", { name: "" }).textContent).toBe("");
  });

  it("says so, and offers no share, when the picture cannot be made", async () => {
    heard("gahwa");
    vi.mocked(makePicture).mockRejectedValue(new Error("This browser cannot draw the picture."));
    renderPassport();
    expect(await screen.findByText(en.passport.share.failed)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Share my passport" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe("the Word passport in Arabic", () => {
  it("leads with the Arabic word, and the picture reads right to left", async () => {
    heard("gahwa");
    renderPassport("ar");
    expect(screen.getByRole("heading", { level: 1, name: ar.passport.title })).toBeTruthy();
    expect(screen.getByText(`${ar.categories.food_hospitality} · 1 من 20`)).toBeTruthy();
    const row = wordRow(/^قهوة/);
    expect(row.textContent).toContain("ليوا");
    expect(row.textContent).toContain("gahwa");
    await waitFor(() => expect(makePicture).toHaveBeenCalled());
    expect(vi.mocked(makePicture).mock.calls[0][0]).toMatchObject({
      dir: "rtl",
      title: ar.passport.share.pictureTitle,
      count: "1",
      words: [{ term: "قهوة", transliteration: "gahwa" }],
    });
  });

  it("labels the word sheet in Arabic and gives the meaning in Arabic, marked as machine translated", () => {
    heard("saqr");
    renderPassport("ar");
    fireEvent.click(wordRow(/^صقر/));
    const sheet = screen.getByRole("dialog", { name: "صقر" });
    expect(within(sheet).getByText(ar.word.howToSay)).toBeTruthy();
    expect(within(sheet).getByText("مدينة زايد")).toBeTruthy();
    const event = within(sheet).getByRole("link", { name: "مهرجان الظفرة في مدينة زايد" });
    expect(event.getAttribute("href")).toMatch(/^https:\/\/www\.mediaoffice\.abudhabi\/ar\//);
    const saqr = arabicFile.entries.find((entry) => entry.id === "saqr");
    expect(within(sheet).getByText(saqr!.explanation.ar).getAttribute("lang")).toBe("ar");
    expect(within(sheet).getByText(saqr!.al_dhafra_connection.ar).getAttribute("lang")).toBe("ar");
    expect(within(sheet).queryByText(saqr!.explanation.en)).toBeNull();
    expect(within(sheet).getByText(ar.word.machineArabic)).toBeTruthy();
    expect(within(sheet).queryByText(ar.word.englishOnly)).toBeNull();
  });
});

describe("new stamps", () => {
  it("presses the words heard since the last visit in as stamps, in the order heard, and only once", () => {
    heard("gahwa", "saqr", "dallah");
    renderPassport();
    expect(stampNames()).toEqual(["قهوة", "صقر", "الدلة"]);
    expect([...getSeenIds()].sort()).toEqual(["dallah", "gahwa", "saqr"]);

    cleanup();
    renderPassport();
    expect(screen.queryByRole("region", { name: NEW_STAMPS.en })).toBeNull();
    expect(wordRow(/^Gahwa/)).toBeTruthy();
  });

  it("keeps the stamps on screen while the visitor opens words", () => {
    heard("gahwa", "saqr");
    renderPassport();
    fireEvent.click(wordRow(/^Saqr/));
    expect(screen.getByRole("dialog", { name: "صقر" })).toBeTruthy();
    expect(stampNames()).toEqual(["قهوة", "صقر"]);
  });

  it("stamps only the words not seen before", () => {
    heard("gahwa", "saqr", "dallah");
    markSeen(["gahwa", "dallah"]);
    renderPassport();
    expect(stampNames()).toEqual(["صقر"]);
  });

  it("shows the six latest of many new words", () => {
    const ids = GLOSSARY_TERMS.slice(0, 9).map((term) => term.id);
    heard(...ids);
    renderPassport();
    expect(stampNames()).toEqual(GLOSSARY_TERMS.slice(3, 9).map((term) => term.term));
  });

  it("opens a word from its stamp", () => {
    heard("haqayiq");
    renderPassport();
    const strip = screen.getByRole("region", { name: NEW_STAMPS.en });
    fireEvent.click(within(strip).getByRole("button", { name: "حقايق" }));
    expect(screen.getByRole("dialog", { name: "حقايق" })).toBeTruthy();
  });

  it("presses in a word heard while the passport is open", () => {
    heard("gahwa");
    markSeen(["gahwa"]);
    renderPassport();
    expect(stampNames()).toEqual([]);
    act(() => {
      collect(["saqr"], "majlis");
    });
    expect(stampNames()).toEqual(["صقر"]);
    expect(getSeenIds().has("saqr")).toBe(true);
  });

  it("labels the stamps in Arabic", () => {
    heard("gahwa");
    renderPassport("ar");
    expect(stampNames("ar")).toEqual(["قهوة"]);
  });

  it("shows no stamps for an empty passport", () => {
    renderPassport();
    expect(screen.queryByRole("region", { name: NEW_STAMPS.en })).toBeNull();
  });
});
