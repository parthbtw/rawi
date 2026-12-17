import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import arabicFile from "@rawi/glossary/explanations-ar";
import { DailyWord } from "@/components/app/DailyWord";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { collect, getPassport, resetPassportCacheForTests } from "@/lib/passport/store";

// Every verified word has its Arabic meaning today, so one test makes the
// word's Arabic meaning missing to see the block say it is in English.
const arabicMeaning = vi.hoisted(() => ({ missing: false }));
vi.mock("@/lib/passport/arabic", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/passport/arabic")>();
  return {
    ...actual,
    wordTexts: (...args: Parameters<typeof actual.wordTexts>) =>
      arabicMeaning.missing ? actual.wordTexts({ ...args[0], id: "no-arabic-entry" }, args[1]) : actual.wordTexts(...args),
  };
});

// Phrase of the day on Home: the word in Arabic, its Latin spelling, a one
// line meaning and a link to its page; "Add to my passport" adds it once, as
// a heard word is added; the story line plays only for a word a saved story
// says. Times are fixed in the UAE (+04:00).

const SAMPLES = "https://samples.example/samples";
const ARABIC = new Map(arabicFile.entries.map((entry) => [entry.id, entry]));

function at(when: string) {
  vi.setSystemTime(new Date(when));
}

function show(samplesBaseUrl: string | null = SAMPLES) {
  return render(
    <LanguageProvider>
      <DailyWord samplesBaseUrl={samplesBaseUrl} />
    </LanguageProvider>,
  );
}

function card() {
  return screen.getByTestId("daily-word");
}

beforeEach(() => {
  arabicMeaning.missing = false;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  resetPassportCacheForTests();
  // jsdom has no audio: play and pause only say they happened.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("the phrase of the day", () => {
  it("shows the word in Arabic, its Latin spelling and a one line meaning, linked to its page", () => {
    at("2026-12-18T10:00:00+04:00");
    show();
    const block = card();
    expect(block.dataset.term).toBe("mazayna");
    expect(within(block).getByText("Phrase of the day")).toBeTruthy();
    const link = within(block).getByRole("link");
    expect(link.getAttribute("href")).toBe("/word/mazayna");
    expect(within(link).getByText("Mazayna")).toBeTruthy();
    expect(within(link).getByText("مزاينة").getAttribute("lang")).toBe("ar");
    expect(within(link).getByText(/^A beauty contest judged against set standards\./)).toBeTruthy();
  });

  it("shows the Arabic meaning in Arabic, said on the title line to be a machine translation", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    at("2026-12-18T10:00:00+04:00");
    show();
    const block = card();
    expect(within(block).getByText("عبارة اليوم · ترجمة آلية")).toBeTruthy();
    const link = within(block).getByRole("link");
    expect(within(link).getByText("مزاينة")).toBeTruthy();
    expect(within(link).getByText("mazayna").getAttribute("lang")).toBe("en");
    const arabic = ARABIC.get("mazayna")?.explanation.ar;
    expect(arabic).toBeTruthy();
    expect(within(link).getByText(arabic as string)).toBeTruthy();
  });

  it("says on the title line when a meaning is still in English, in Arabic", () => {
    arabicMeaning.missing = true;
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    at("2026-12-18T10:00:00+04:00");
    show();
    const block = card();
    expect(within(block).getByText("عبارة اليوم · المعنى بالإنجليزية حاليًا")).toBeTruthy();
    expect(within(within(block).getByRole("link")).getByText(/^A beauty contest judged against set standards\./)).toBeTruthy();
  });

  it("keeps the notes on the title line, so the block has one height on every day", () => {
    const days = ["2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"];
    for (const lang of ["en", "ar"]) {
      for (const day of days) {
        window.localStorage.setItem(LANG_STORAGE_KEY, lang);
        at(`${day}T10:00:00+04:00`);
        show();
        // The title line and the word's row: no note line between them.
        const group = card().firstElementChild as HTMLElement;
        expect([...group.children].map((child) => child.tagName), `${lang} ${day}`).toEqual(["P", "UL"]);
        cleanup();
      }
    }
  });

  it("adds the word to the passport once, as a heard word is added", () => {
    at("2026-12-18T10:00:00+04:00");
    show();
    fireEvent.click(within(card()).getByRole("button", { name: "Add to my passport" }));
    expect(getPassport().words).toEqual([
      {
        id: "mazayna",
        firstHeard: "2026-12-18T06:00:00.000Z",
        lastHeard: "2026-12-18T06:00:00.000Z",
        times: 1,
        sources: ["daily"],
      },
    ]);
    const done = within(card()).getByRole("button", { name: "Added to your passport" });
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(within(card()).getByRole("status").textContent).toBe("Added to your passport");
    fireEvent.click(done);
    expect(within(card()).queryByRole("button", { name: "Add to my passport" })).toBeNull();
    expect(getPassport().words).toHaveLength(1);
    expect(getPassport().words[0].times).toBe(1);
  });

  it("says so when the word is already in the passport, and leaves it as it was", () => {
    collect(["mazayna"], "story", new Date("2026-12-15T10:00:00+04:00"));
    at("2026-12-18T10:00:00+04:00");
    show();
    const already = within(card()).getByRole("button", { name: "Already in your passport" });
    expect((already as HTMLButtonElement).disabled).toBe(true);
    expect(within(card()).queryByRole("button", { name: "Add to my passport" })).toBeNull();
    expect(getPassport().words[0]).toMatchObject({ id: "mazayna", times: 1, sources: ["story"] });
  });

  it("says it in Arabic when the word is already there", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    collect(["mazayna"], "listen");
    at("2026-12-18T10:00:00+04:00");
    show();
    expect(within(card()).getByRole("button", { name: "في جوازك بالفعل" })).toBeTruthy();
  });

  it("shows no audio button when no saved story says the word", () => {
    at("2026-12-18T10:00:00+04:00");
    show();
    expect(within(card()).queryByRole("button", { name: "Hear it" })).toBeNull();
    expect(card().querySelector("audio")).toBeNull();
    expect(within(card()).queryByText(/computer voice/)).toBeNull();
    expect(within(card()).getByText("Phrase of the day")).toBeTruthy();
  });

  it("offers the story line, said to be a computer voice, on a day whose word a saved story says", () => {
    at("2026-12-21T10:00:00+04:00");
    show();
    expect(card().dataset.term).toBe("bisht");
    expect(within(card()).getByRole("button", { name: "Hear it" })).toBeTruthy();
    expect(card().querySelector("audio")?.getAttribute("src")).toBe(`${SAMPLES}/heritage-2.wav#t=0.13,2.4`);
    expect(within(card()).getByText("Phrase of the day · Example, computer voice")).toBeTruthy();
  });

  it("says both notes on the title line in Arabic on a day with the story line", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    at("2026-12-21T10:00:00+04:00");
    show();
    expect(within(card()).getByRole("button", { name: "استمع إليها" })).toBeTruthy();
    expect(within(card()).getByText("عبارة اليوم · ترجمة آلية · مثال، بصوت حاسوبي")).toBeTruthy();
  });

  it("offers no sound without the address of the stories' audio", () => {
    at("2026-12-21T10:00:00+04:00");
    show(null);
    expect(within(card()).queryByRole("button", { name: "Hear it" })).toBeNull();
    expect(card().querySelector("audio")).toBeNull();
    expect(within(card()).getByText("Phrase of the day")).toBeTruthy();
  });

  it("plays only that line: it jumps to the line's start and stops at its end", () => {
    at("2026-12-22T10:00:00+04:00");
    show();
    expect(card().dataset.term).toBe("saloona");
    const audio = card().querySelector("audio") as HTMLAudioElement;
    let time = 0;
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      get: () => time,
      set: (value: number) => {
        time = value;
      },
    });
    Object.defineProperty(audio, "seekable", {
      configurable: true,
      get: () => ({ length: 1, start: () => 0, end: () => 10.43 }),
    });
    fireEvent.click(within(card()).getByRole("button", { name: "Hear it" }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    expect(time).toBe(3.52);
    expect(within(card()).getByRole("button", { name: "Stop" })).toBeTruthy();
    // The voice reaches the end of the line: it stops there.
    time = 5.96;
    act(() => {
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(within(card()).getByRole("button", { name: "Hear it" })).toBeTruthy();
  });

  it("plays silent until a file that cannot jump reaches the line", () => {
    at("2026-12-22T10:00:00+04:00");
    show();
    const audio = card().querySelector("audio") as HTMLAudioElement;
    let time = 0;
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      get: () => time,
      // A file served without byte ranges ignores a jump.
      set: () => undefined,
    });
    Object.defineProperty(audio, "seekable", {
      configurable: true,
      get: () => ({ length: 1, start: () => 0, end: () => 0 }),
    });
    fireEvent.click(within(card()).getByRole("button", { name: "Hear it" }));
    time = 1;
    act(() => {
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(audio.muted).toBe(true);
    time = 3.6;
    act(() => {
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(audio.muted).toBe(false);
  });

  it("moves to the next word at midnight in the UAE while Home stays open", () => {
    at("2026-12-20T23:59:58+04:00");
    show();
    expect(card().dataset.term).toBe("shir-nabati");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(card().dataset.term).toBe("bisht");
  });

  it("shows the day's word when the page comes back after the phone slept past midnight", () => {
    at("2026-12-20T22:00:00+04:00");
    show();
    expect(card().dataset.term).toBe("shir-nabati");
    // A phone asleep runs no timer: the clock moves on, the timer does not
    // fire, and the page looks at the date again when it is seen again.
    const wakes: [string, EventTarget, string][] = [
      ["2026-12-21T07:00:00+04:00", document, "bisht"],
      ["2026-12-22T07:00:00+04:00", window, "saloona"],
      ["2026-12-23T07:00:00+04:00", window, "kanaad"],
    ];
    const events = ["visibilitychange", "pageshow", "focus"];
    wakes.forEach(([when, target, word], index) => {
      vi.setSystemTime(new Date(when));
      act(() => {
        target.dispatchEvent(new Event(events[index]));
      });
      expect(card().dataset.term).toBe(word);
    });
  });
});
