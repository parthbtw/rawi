import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultsScreen } from "@/app/results/_parts/ResultsScreen";
import { StudyResult } from "@/app/results/_parts/StudyResult";
import { CollectScreen } from "@/app/study/_parts/CollectScreen";
import { resetStudyFrameForTests } from "@/app/study/_parts/StudyFrame";
import { type ScreenCaptions, StudyScreen } from "@/app/study/_parts/StudyScreen";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { modelOf, planFor, PRACTICE_CLIP, STUDY_CLIPS } from "@/lib/study/plan";
import type { Session } from "@/lib/study/session";
import { LICENCE_URL, MIXAT_URL } from "@/lib/study/source";
import { STORAGE_KEY } from "@/lib/study/storage";
import { makeAnswersFile } from "@/lib/study/transfer";
import { resetStudyStoreForTests } from "@/lib/study/useStudyStore";
import { finishedSession, minutes } from "./helpers";

const BASE = "https://samples.example/samples";

// Every caption names its clip and its kind, so a test can see which one is shown.
const CAPTIONS: ScreenCaptions = {
  clips: Object.fromEntries(
    STUDY_CLIPS.map((clip) => [
      clip,
      {
        [modelOf("general")]: { arabic: `general ${clip}`, english: `general english ${clip}` },
        [modelOf("rawi")]: { arabic: `rawi ${clip}`, english: `rawi english ${clip}` },
      },
    ]),
  ),
  practice: { arabic: "practice arabic", english: "practice english" },
};

let fetchSpy: ReturnType<typeof vi.spyOn>;
let scrollSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  window.localStorage.clear();
  resetStudyStoreForTests();
  resetStudyFrameForTests();
  // jsdom does not scroll: a new step's move to the top is only recorded.
  scrollSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  // jsdom has no audio: Play starts at once, and a test ends the clip itself.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  fetchSpy = vi.spyOn(globalThis, "fetch");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("dir");
});

function stored(): Session[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as { sessions: Session[] }).sessions : [];
}

function audio(): HTMLAudioElement {
  const element = document.querySelector("audio");
  if (!element) throw new Error("no audio element");
  return element;
}

/** The Arabic caption on screen; CaptionLine sets each word apart. */
function caption(): string | null {
  return document.querySelector('p[lang="ar"]')?.textContent ?? null;
}

function typeNumber(digits: string) {
  for (const digit of digits) {
    fireEvent.click(screen.getByRole("button", { name: digit }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
}

/** The big number under "Rawi, word error rate" at the top of the results page. */
function headline(): string | null {
  return screen.getByText("Rawi, word error rate").nextElementSibling?.textContent ?? null;
}

/** Plays the clip on screen to its end and gives the three answers. */
async function hearAndAnswer(choice = 0) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Play/ }));
  });
  fireEvent(audio(), new Event("ended"));
  const radios = screen.getAllByRole("radio");
  expect(radios).toHaveLength(14);
  fireEvent.click(radios[choice]);
  fireEvent.click(radios[4 + 3]);
  fireEvent.click(radios[9 + 2]);
}

describe("the study screen", () => {
  it("does not start while the English lines are missing", () => {
    render(<StudyScreen captions={null} samplesBaseUrl={BASE} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Listener study");
    expect(screen.getByText(/English lines of its clips are missing/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" }).hasAttribute("disabled")).toBe(true);
  });

  it("names where the clips come from, with links to Mixat and its licence", () => {
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    expect(screen.getByRole("heading", { name: "Where the clips come from" })).toBeTruthy();
    const credit = screen.getByText(/real Emirati speech from Mixat/);
    expect(credit.textContent).toContain("Maryam Khalifa Al Ali and Hanan Aldarmaki");
    expect(credit.textContent).toContain("CC BY-NC-SA 4.0");
    expect(credit.textContent).toContain("otherwise unchanged");
    expect(screen.getByRole("link", { name: /Mixat on Hugging Face/ }).getAttribute("href")).toBe(MIXAT_URL);
    expect(screen.getByRole("link", { name: /Licence text/ }).getAttribute("href")).toBe(LICENCE_URL);
  });

  it("does not start without the clip store", () => {
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={null} />);
    expect(screen.getByText(/not connected to the clip store/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" }).hasAttribute("disabled")).toBe(true);
  });

  it("runs one person through the practice clip and the ten clips, keeping every answer on the phone", async () => {
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your number");
    typeNumber("1");

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("About you");
    fireEvent.click(screen.getByRole("radio", { name: "Mostly" }));
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    fireEvent.click(screen.getByRole("button", { name: "Start the practice clip" }));

    // The practice clip: captions only after Play, questions only after the end.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Practice clip");
    expect(audio().getAttribute("src")).toBe(`${BASE}/${PRACTICE_CLIP}.wav`);
    expect(caption()).toBeNull();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    const next = () => screen.getByRole("button", { name: /^(Next clip|Finish)$/ });
    expect(next().hasAttribute("disabled")).toBe(true);
    await hearAndAnswer();
    expect(caption()).toBe("practice arabic");
    expect(next().hasAttribute("disabled")).toBe(false);
    fireEvent.click(next());

    const plan = planFor(1);
    for (let index = 0; index < plan.length; index++) {
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(`Clip ${index + 1} of 10`);
      const clip = plan[index].clip;
      expect(audio().getAttribute("src")).toBe(`${BASE}/${clip}.wav`);
      await hearAndAnswer(index % 4);
      // The captions are those of the kind the plan gives this clip, and
      // nothing on the screen names the model.
      expect(caption()).toBe(`${plan[index].kind} ${clip}`);
      expect(screen.queryByText(/OpenAI|Cohere|Rawi fine-tuned/)).toBeNull();
      fireEvent.click(next());
    }

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thank you");
    const [session] = stored();
    expect(session.person).toBe(1);
    expect(session.about).toEqual({ followsEmirati: "mostly", readsBetter: "ar" });
    expect(session.finishedAt).not.toBeNull();
    expect(session.practice.answeredAt).not.toBeNull();
    expect(session.clips.map((answer) => [answer.clip, answer.kind, answer.model])).toEqual(
      plan.map((planned) => [planned.clip, planned.kind, planned.model]),
    );
    for (const answer of session.clips) {
      expect(answer.plays).toBe(1);
      expect(answer.heardToEnd).toBe(true);
      expect(answer.understood).toBe(4);
      expect(answer.trust).toBe(3);
      expect(answer.lang).toBe("en");
    }
    // The person's first choice each time, read back through the answer order.
    session.clips.forEach((answer, index) => {
      expect(answer.gist).toBe(answer.optionOrder[index % 4]);
    });
    // Nothing was sent anywhere.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("starts every new step at its title: the page moves to the top and the title takes focus", async () => {
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    const title = () => screen.getByRole("heading", { level: 1 });
    // The first screen keeps the browser's own focus.
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(title().textContent).toBe("Your number");
    expect(document.activeElement).toBe(title());
    expect(scrollSpy).toHaveBeenLastCalledWith({ top: 0 });

    typeNumber("1");
    fireEvent.click(screen.getByRole("button", { name: "Start the practice clip" }));
    expect(title().textContent).toBe("Practice clip");
    expect(document.activeElement).toBe(title());

    // Next clip sits at the foot of the page, under the questions: each new
    // clip opens at its top, where its Play button is.
    for (const expected of ["Clip 1 of 10", "Clip 2 of 10"]) {
      await hearAndAnswer();
      scrollSpy.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Next clip" }));
      expect(title().textContent).toBe(expected);
      expect(document.activeElement).toBe(title());
      expect(scrollSpy).toHaveBeenCalledWith({ top: 0 });
    }
  });

  it("refuses a number that finished on this phone, and a number out of range", () => {
    const done = finishedSession(2, () => ({ gist: 0, understood: 5, trust: 5 }));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: [done] }));
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    expect(screen.getByText("Person 2")).toBeTruthy();
    expect(screen.getByText("Finished")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    typeNumber("2");
    expect(screen.getByRole("alert").textContent).toMatch(/Number 2 has already finished/);
    fireEvent.click(screen.getByRole("button", { name: "Delete the last digit" }));
    typeNumber("0");
    expect(screen.getByRole("alert").textContent).toMatch(/from 1 to 99/);
  });

  it("goes on with a session that stopped", async () => {
    const done = finishedSession(3, () => ({ gist: 0, understood: 5, trust: 5 }), { id: "stopped-session-3" });
    // The same person, stopped after two clips.
    const stopped: Session = {
      ...done,
      finishedAt: null,
      clips: done.clips.map((answer, index) =>
        index < 2
          ? answer
          : { ...answer, plays: 0, heardToEnd: false, gist: null, understood: null, trust: null, lang: null, answeredAt: null },
      ),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: [stopped] }));
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    fireEvent.click(screen.getByText("Stopped at clip 3 of 10"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Clip 3 of 10");
    expect(audio().getAttribute("src")).toBe(`${BASE}/${stopped.clips[2].clip}.wav`);
  });

  it("shows a way to try again when a clip cannot load", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.reject(new Error("no file")));
    render(<StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    typeNumber("5");
    fireEvent.click(screen.getByRole("button", { name: "Start the practice clip" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Play/ }));
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/could not be loaded/);
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("mirrors in Arabic and asks the questions in Arabic", async () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    // The study is not on the English-only list, so it turns right to left.
    window.history.replaceState(null, "", "/study");
    render(
      <LanguageProvider>
        <StudyScreen captions={CAPTIONS} samplesBaseUrl={BASE} />
      </LanguageProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("دراسة المستمعين");
    expect(document.documentElement.getAttribute("dir")).toBe("rtl");
    fireEvent.click(screen.getByRole("button", { name: "ابدأ" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("رقمك");
  });
});

describe("the results screen", () => {
  it("shows the benchmark numbers, the weak spot and the synthetic heritage set", () => {
    render(<ResultsScreen />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Results");
    expect(headline()).toBe("11.9%");
    expect(screen.getAllByText("11.9%").length).toBeGreaterThan(0);
    expect(screen.getByText("Version 0: 16.0%")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Where Rawi is weaker" })).toBeTruthy();
    expect(screen.getByText(/higher than version 0's: 9\.2 against 8\.4/)).toBeTruthy();
    expect(screen.getByText(/The heritage test set is synthetic speech\. Rawi was also trained/)).toBeTruthy();
    expect(screen.getByText("11.880 against 16.021")).toBeTruthy();
    expect(screen.getByText("22.627 against 30.731")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Casablanca/ }));
    expect(headline()).toBe("22.6%");
    expect(screen.getAllByText("22.6%").length).toBeGreaterThan(0);
    expect(screen.getByText("Version 0: 30.7%")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Heritage/ }));
    expect(headline()).toBe("4.4%");
    expect(screen.getByText("Version 0: 9.9%")).toBeTruthy();
    expect(screen.getByText("Synthetic speech, not checked by a native speaker")).toBeTruthy();
    expect(screen.getAllByText("181 of 191 terms").length).toBeGreaterThan(0);
  });

  it("shows no listener study and links nowhere in it, in English and Arabic", () => {
    // The study did not run: no section, no tile, no empty count, no date.
    const english = render(<ResultsScreen />);
    expect(screen.queryByRole("heading", { name: "Listener study" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Study" })).toBeNull();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/home",
      "#results-weaker",
      "#results-heritage",
      "#results-rule",
      "#results-limits",
      "https://github.com/parthbtw/rawi/blob/main/docs/benchmark.md",
    ]);
    expect(english.container.querySelector("#results-study")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Listener study|Planned for|of 5/);
    english.unmount();

    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    window.history.replaceState(null, "", "/results");
    render(
      <LanguageProvider>
        <ResultsScreen />
      </LanguageProvider>,
    );
    expect(screen.queryByRole("heading", { name: "دراسة المستمعين" })).toBeNull();
    expect(screen.queryByRole("link", { name: "الدراسة" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/الدراسة|دراسة المستمعين|مقررة/);
  });

  it("joins a set's name and its clip count with the Arabic comma in Arabic", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    window.history.replaceState(null, "", "/results");
    render(
      <LanguageProvider>
        <ResultsScreen />
      </LanguageProvider>,
    );
    // The tab's name for screen readers.
    expect(screen.getByRole("tab", { name: /التراث، 156/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d, \d/);
  });
});

describe("the study count, shown on the page that joins the answers files", () => {
  const sessions = () =>
    [1, 2].map((person) =>
      finishedSession(person, (_clip, kind) => ({ gist: kind === "rawi" ? 0 : 1, understood: 4, trust: 4 }), {
        start: person * 30,
      }),
    );

  it("counts the sessions once their answers are in", () => {
    render(<StudyResult sessions={sessions()} />);
    expect(screen.getByText(/People heard ten real Emirati Arabic clips/)).toBeTruthy();
    // Each person saw five clips with each kind of captions.
    expect(screen.getByText("10 of 10")).toBeTruthy();
    expect(screen.getByText("0 of 10")).toBeTruthy();
    expect(screen.getByText("2 people")).toBeTruthy();
  });

  it("says there are no answers yet, never a planned date", () => {
    render(<StudyResult sessions={[]} />);
    expect(screen.getByText("No answers yet")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Planned for/);
  });

  it("joins the spread of the answers with the Arabic comma in Arabic", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    window.history.replaceState(null, "", "/study/collect");
    render(
      <LanguageProvider>
        <StudyResult sessions={sessions()} />
      </LanguageProvider>,
    );
    expect(document.body.textContent).toMatch(/\d، \d/);
    expect(document.body.textContent).not.toMatch(/\d, \d/);
  });
});

describe("the collect screen", () => {
  it("reads answers files, refuses a broken one and counts the rest", async () => {
    const { container } = render(<CollectScreen />);
    expect(screen.getByText("No answers yet")).toBeTruthy();
    const sessions = [1, 2].map((person) =>
      finishedSession(person, () => ({ gist: 0, understood: 3, trust: 3 }), { start: person * 30 }),
    );
    const good = new File([JSON.stringify(makeAnswersFile(sessions, minutes(90)))], "phone-a.json");
    const bad = new File(["not json"], "phone-b.json");
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("no file input");
    await act(async () => {
      fireEvent.change(input, { target: { files: [good, bad] } });
    });
    expect(await screen.findByText("phone-a.json")).toBeTruthy();
    expect(screen.getByText("2 sessions")).toBeTruthy();
    expect(screen.getByText("Not used: This is not a study answers file.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save the joined file" })).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
