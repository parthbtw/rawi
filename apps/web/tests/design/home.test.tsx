import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HomeSpecimen } from "@/app/gallery/_specimens/Home";
import { PLACES, STORIES, WORDS } from "@/app/gallery/_specimens/homeData";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en, type Plural } from "@/i18n/strings.en";

const arabicForm = (forms: Plural, n: number): string =>
  forms[new Intl.PluralRules("ar").select(n) as keyof Plural] ?? forms.other;

describe("Home specimen", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/gallery/home");
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("says under the big number what it counts, and reads the two together", () => {
    render(
      <LanguageProvider>
        <HomeSpecimen />
      </LanguageProvider>,
    );
    const words = screen.getByText(en.home.countStories.other);
    expect(words.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText(`${STORIES.length} ${en.home.countStories.other}`).className).toBe("sr-only");

    act(() => screen.getByRole("tab", { name: new RegExp(en.home.places) }).click());
    expect(screen.getByText(en.home.countPlaces.other).getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText(`${PLACES.length} ${en.home.countPlaces.other}`).className).toBe("sr-only");

    act(() => screen.getByRole("tab", { name: new RegExp(en.home.words) }).click());
    expect(screen.getByText(`${WORDS.length} ${en.home.countWords.other}`).className).toBe("sr-only");
  });

  it("uses the Arabic form that fits each count", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    render(
      <LanguageProvider>
        <HomeSpecimen />
      </LanguageProvider>,
    );
    const stories = arabicForm(ar.home.countStories, STORIES.length);
    expect(screen.getByText(stories).getAttribute("aria-hidden")).toBe("true");

    act(() => screen.getByRole("tab", { name: new RegExp(ar.home.words) }).click());
    // 138 words take the "many" form: the singular noun after the number.
    expect(screen.getByText(arabicForm(ar.home.countWords, WORDS.length))).toBeTruthy();
    expect(arabicForm(ar.home.countWords, 138)).toBe(ar.home.countWords.many);
    expect(arabicForm(ar.home.countPlaces, 9)).toBe(ar.home.countPlaces.few);
  });
});
