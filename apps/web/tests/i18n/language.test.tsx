import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ENGLISH_ONLY_PATHS, isEnglishOnly } from "@/i18n/englishOnly";
import {
  defaultLang,
  directionOf,
  LANG_STORAGE_KEY,
  LANGUAGE_BOOT_SCRIPT,
  LanguageProvider,
  useLanguage,
} from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  const root = document.documentElement;
  root.removeAttribute("lang");
  root.removeAttribute("dir");
  root.removeAttribute("data-lang-pending");
});

describe("language", () => {
  it("starts Arabic phones in Arabic and everyone else in English", () => {
    expect(defaultLang("ar-AE")).toBe("ar");
    expect(defaultLang("AR")).toBe("ar");
    expect(defaultLang("en-GB")).toBe("en");
    expect(defaultLang("ur-PK")).toBe("en");
    expect(defaultLang(undefined)).toBe("en");
    expect(directionOf("ar")).toBe("rtl");
    expect(directionOf("en")).toBe("ltr");
  });

  it("knows which pages are still English only", () => {
    expect(isEnglishOnly("/listen/check")).toBe(true);
    // Welcome, Clip, the story player, Listen, the study and the results take
    // their text from the strings files.
    expect(isEnglishOnly("/results")).toBe(false);
    expect(isEnglishOnly("/study/collect")).toBe(false);
    expect(isEnglishOnly("/")).toBe(false);
    expect(isEnglishOnly("/clip")).toBe(false);
    expect(isEnglishOnly("/story/heritage-2")).toBe(false);
    expect(isEnglishOnly("/listen")).toBe(false);
    expect(isEnglishOnly("/gallery")).toBe(false);
    expect(isEnglishOnly("/clipboard")).toBe(false);
    expect(isEnglishOnly("/passport")).toBe(false);
  });

  it("lists only pages that exist", () => {
    const appDir = join(__dirname, "..", "..", "app");
    for (const path of ENGLISH_ONLY_PATHS) {
      const dir = join(appDir, ...path.split("/").filter(Boolean));
      expect(statSync(dir).isDirectory(), path).toBe(true);
      expect(readdirSync(dir).some((name) => name === "page.tsx" || statSync(join(dir, name)).isDirectory()), path).toBe(true);
    }
  });
});

describe("the boot script", () => {
  const boot = () => new Function(LANGUAGE_BOOT_SCRIPT)();

  it("turns the page right to left before paint for a visitor who reads Arabic", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    window.history.replaceState(null, "", "/gallery");
    boot();
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.hasAttribute("data-lang-pending")).toBe(true);
  });

  it("leaves English-only pages left to right", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    window.history.replaceState(null, "", "/listen/check");
    boot();
    expect(document.documentElement.getAttribute("dir")).toBeNull();
    expect(document.documentElement.hasAttribute("data-lang-pending")).toBe(false);
  });

  it("does nothing for English", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "en");
    window.history.replaceState(null, "", "/gallery");
    boot();
    expect(document.documentElement.getAttribute("dir")).toBeNull();
  });
});

function Probe() {
  const { t, lang, dir, plural, number, setLang } = useLanguage();
  return (
    <div>
      <p data-testid="lang">{`${lang} ${dir}`}</p>
      <p data-testid="text">{t.home.places}</p>
      <p data-testid="plural">{plural(t.home.heritageWords, 11)}</p>
      <p data-testid="number">{number(1234)}</p>
      <button type="button" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
        switch
      </button>
    </div>
  );
}

describe("LanguageProvider", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/gallery");
  });

  it("gives English outside a provider", () => {
    render(<Probe />);
    expect(screen.getByTestId("lang").textContent).toBe("en ltr");
    expect(screen.getByTestId("plural").textContent).toBe("11 heritage words");
  });

  it("switches language, keeps the choice and picks Arabic plural forms with Western digits", () => {
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    act(() => screen.getByRole("button").click());
    expect(screen.getByTestId("lang").textContent).toBe("ar rtl");
    expect(screen.getByTestId("text").textContent).toBe(ar.home.places);
    // 11 takes the "many" form in Arabic.
    expect(screen.getByTestId("plural").textContent).toBe("11 كلمة تراثية");
    expect(screen.getByTestId("number").textContent).toBe("1,234");
    expect(window.localStorage.getItem(LANG_STORAGE_KEY)).toBe("ar");
  });
});
