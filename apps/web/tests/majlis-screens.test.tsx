import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StageRoom } from "@/app/stage/_components/StageRoom";
import { StageStart } from "@/app/stage/_components/StageStart";
import { JoinCard } from "@/app/majlis/_components/JoinCard";
import { JoinFlow } from "@/app/majlis/_components/JoinFlow";
import { MicPanel } from "@/app/majlis/_components/MicPanel";
import { MajlisHome } from "@/app/majlis/_components/MajlisHome";
import { WithAddress } from "@/app/majlis/_components/WithAddress";
import { metadata as hostMetadata } from "@/app/majlis/host/[roomId]/page";
import { metadata as joinCodeMetadata } from "@/app/majlis/join/[code]/page";
import { metadata as stageRoomMetadata } from "@/app/stage/[roomId]/page";
import { angleForLoudness, OPEN_ANGLE } from "@/design/mark";
import { isEnglishOnly } from "@/i18n/englishOnly";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import type { LiveCaptioner, LiveSnapshot } from "@/lib/live";
import { MajlisApiError, type OutgoingLine } from "@/lib/majlis/client";
import { hostRoom, saveHostRoom } from "@/lib/majlis/device";
import { languageOptions, nativeName, translationOf } from "@/lib/majlis/display";
import { GROUND_CAP_RMS, groundLoudness } from "@/lib/majlis/hostGround";
import { HOST_MAX_SECONDS, HOST_WARN_SECONDS, minutesBeforeStop } from "@/lib/majlis/hostLimit";
import { hostPath, isRoomCode, joinPath, joinUrl, shortJoinAddress, stagePath } from "@/lib/majlis/joinLink";
import {
  backlogAfter,
  languagesShown,
  newestQuestion,
  STAGE_BACKLOG,
  stageLanguage,
  stageScale,
} from "@/lib/majlis/stage";
import type { MajlisLine, MajlisRoom, MajlisRoomStatus, PublicQuestion, SendLinesResponse } from "@/lib/majlis/types";
import { useClipPlayer } from "@/lib/majlis/useClipPlayer";
import { useHostSender } from "@/lib/majlis/useHostSender";

const ROOM_ID = "0b6f8f0e-8a8e-4d0c-9d43-1f0a2b3c4d5e";

function line(seq: number, ar: string, tr: Record<string, string> = {}): MajlisLine {
  return { seq, ar, tr, terms: [], src: "mic", start: null, end: null };
}

function room(overrides: Partial<MajlisRoom> = {}): MajlisRoom {
  return {
    id: ROOM_ID,
    code: "123456",
    topic: "majlis-abcdefghijklmnopqrstuv",
    title: "Majlis at Liwa",
    status: "open",
    created_at: "2026-12-14T00:00:00Z",
    expires_at: "2026-12-15T00:00:00Z",
    saved: false,
    line_count: 2,
    phones: 3,
    langs: ["en"],
    ...overrides,
  };
}

function question(id: string, ar: string | null, text: string, lang = "en"): PublicQuestion {
  return { id, lang, text, ar, decided_at: `2026-12-14T00:0${id.length}:00Z` };
}

describe("Majlis links", () => {
  it("builds the join, stage and host addresses", () => {
    expect(isRoomCode("123456")).toBe(true);
    expect(isRoomCode("12345")).toBe(false);
    expect(isRoomCode("12345a")).toBe(false);
    expect(joinPath("123456")).toBe("/majlis/join/123456");
    expect(joinUrl("https://rawi.example/", "123456")).toBe("https://rawi.example/majlis/join/123456");
    expect(shortJoinAddress("https://rawi.example/")).toBe("rawi.example/majlis/join");
    expect(stagePath(ROOM_ID)).toBe(`/stage/${ROOM_ID}`);
    expect(stagePath(ROOM_ID, "hi")).toBe(`/stage/${ROOM_ID}?lang=hi`);
    expect(hostPath(ROOM_ID)).toBe(`/majlis/host/${ROOM_ID}`);
  });
});

describe("Majlis display", () => {
  it("keeps a translation's place while it may still come, then gives up", () => {
    const waiting = line(0, "مرحبا");
    expect(translationOf(waiting, "en", { arrivedAt: 0, now: 1_000, catchingUp: false }).state).toBe("pending");
    expect(translationOf(waiting, "en", { arrivedAt: 0, now: 25_000, catchingUp: false }).state).toBe("failed");
    expect(translationOf(waiting, "en", { arrivedAt: 0, now: 25_000, catchingUp: true }).state).toBe("pending");
    expect(translationOf(waiting, "ar", { arrivedAt: 0, now: 0, catchingUp: false }).state).toBe("none");
    expect(translationOf(line(0, "مرحبا", { en: "Hello" }), "en", { arrivedAt: 0, now: 0, catchingUp: false })).toEqual({
      state: "ready",
      text: "Hello",
    });
  });

  it("lists Arabic only first, then each reading language in its own script", () => {
    const options = languageOptions("Arabic only", "en");
    expect(options.map((option) => option.value)).toEqual(["ar", "en", "hi", "ur"]);
    expect(options[2]).toEqual({ value: "hi", label: "हिन्दी", lang: "hi" });
    expect(nativeName("ur")).toBe("اردو");
    expect(nativeName("xx")).toBe("xx");
  });
});

describe("Majlis stage helpers", () => {
  it("scales the 1920 by 1080 picture to fit the window", () => {
    expect(stageScale(1920, 1080)).toBe(1);
    expect(stageScale(1280, 800)).toBeCloseTo(2 / 3);
    expect(stageScale(3840, 1080)).toBe(1);
    expect(stageScale(0, 1080)).toBe(1);
  });

  it("reads the language from the address, English when it names none", () => {
    expect(stageLanguage(undefined)).toBe("en");
    expect(stageLanguage("hi")).toBe("hi");
    expect(stageLanguage(["ur", "hi"])).toBe("ur");
    expect(stageLanguage("ar")).toBe("ar");
    expect(stageLanguage("fr")).toBe("en");
  });

  it("loads about the last lines of a long room", () => {
    expect(backlogAfter(0)).toBe(-1);
    expect(backlogAfter(5)).toBe(-1);
    expect(backlogAfter(200)).toBe(200 - STAGE_BACKLOG - 1);
  });

  it("shows each reading language once, in the order it first appeared", () => {
    const lines = [line(0, "أ", { hi: "a" }), line(1, "ب", { en: "b", ur: "c", ar: "x" })];
    expect(languagesShown(["en"], lines)).toEqual(["en", "hi", "ur"]);
    expect(languagesShown([], [])).toEqual([]);
  });

  it("picks the newest question not shown before", () => {
    const questions = [question("a", "أ", "A"), question("bb", "ب", "B")];
    expect(newestQuestion(questions, new Set())?.id).toBe("bb");
    expect(newestQuestion(questions, new Set(["bb"]))?.id).toBe("a");
    expect(newestQuestion(questions, new Set(["a", "bb"]))).toBeNull();
  });
});

type Answers = {
  room?: () => Response;
  lines?: MajlisLine[];
};

function stubServer(answers: Answers) {
  const calls: string[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/lines?")) {
      return Response.json({
        room: { status: "open", line_count: answers.lines?.length ?? 0, phones: 3 },
        lines: answers.lines ?? [],
      });
    }
    if (answers.room) return answers.room();
    return Response.json({ room: room(), questions: [], realtime: null });
  });
  vi.stubGlobal("fetch", fetchStub);
  return calls;
}

describe("Majlis stage screen", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the newest lines, the code to join, a light per phone and a badge per language", async () => {
    stubServer({
      lines: [
        line(0, "مرحبا بكم في المجلس", { en: "Welcome to the majlis" }),
        line(1, "نبدأ بالقهوة", { en: "We start with coffee", hi: "हम कॉफी से शुरू करते हैं" }),
      ],
    });
    render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByText("We start with coffee")).toBeTruthy();
    expect(screen.getByText("Welcome to the majlis")).toBeTruthy();
    expect(screen.getByText("123 456")).toBeTruthy();
    const url = `${window.location.origin}/majlis/join/123456`;
    expect(screen.getByRole("img", { name: url })).toBeTruthy();
    expect(screen.getByRole("img", { name: "3 phones reading" })).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();
    expect(screen.getByText("हिन्दी")).toBeTruthy();
    expect(screen.getByRole("main")).toBeTruthy();
  });

  it("says when the speaker has not started, and shows no translation row for Arabic only", async () => {
    stubServer({ lines: [] });
    render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByText("The captions appear here when the speaker starts.")).toBeTruthy();
    cleanup();

    stubServer({ lines: [line(0, "مرحبا", { en: "Hello" })] });
    const { container } = render(<StageRoom roomId={ROOM_ID} lang="ar" />);
    await waitFor(() => expect(container.querySelector('[lang="ar"]')?.textContent).toContain("مرحبا"));
    expect(screen.queryByText("Hello")).toBeNull();
  });

  it("shows a question the host chooses, in standard Arabic, but not one chosen before it opened", async () => {
    const earlier = question("q1", "سؤال قديم", "An old question");
    const chosen = question("q22", "ممّ يصنع البشت؟", "What is a bisht made of?");
    let roomCalls = 0;
    stubServer({
      lines: [line(0, "مرحبا", { en: "Hello" })],
      room: () => {
        roomCalls += 1;
        const questions = roomCalls === 1 ? [earlier] : [earlier, chosen];
        return Response.json({ room: room(), questions, realtime: null });
      },
    });
    const { container } = render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByText("What is a bisht made of?")).toBeTruthy();
    expect(screen.getByText("Question from the room · In standard Arabic")).toBeTruthy();
    expect(container.textContent).toContain("البشت");
    expect(container.textContent).not.toContain("سؤال قديم");
  });

  it("says when the room does not exist, and offers a retry when the network failed", async () => {
    stubServer({
      room: () =>
        Response.json({ error: { code: "room_not_found", message: "gone" } }, { status: 404 }),
    });
    render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByText("This Majlis no longer exists.")).toBeTruthy();
    expect(screen.getByText("The big screen of a Majlis opens from its host page.")).toBeTruthy();
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("says the Majlis has ended and stops offering the code", async () => {
    stubServer({
      lines: [line(0, "مرحبا", { en: "Hello" })],
      room: () => Response.json({ room: room({ status: "ended" }), questions: [], realtime: null }),
    });
    render(<StageRoom roomId={ROOM_ID} lang="en" />);
    expect(await screen.findByText("This Majlis has ended. Thank you for listening.")).toBeTruthy();
    expect(screen.queryByText("123 456")).toBeNull();
  });
});

describe("Majlis stage in the Arabic interface", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    const root = document.documentElement;
    root.removeAttribute("lang");
    root.removeAttribute("dir");
  });

  it("is no longer an English-only page", () => {
    expect(isEnglishOnly("/stage")).toBe(false);
    expect(isEnglishOnly(`/stage/${ROOM_ID}`)).toBe(false);
  });

  it("turns the big screen right to left and keeps the code in reading order", async () => {
    window.history.replaceState(null, "", `/stage/${ROOM_ID}`);
    stubServer({ lines: [line(0, "مرحبا", { en: "Hello" }), line(1, "حياكم الله", { en: "Welcome" })] });
    render(
      <LanguageProvider>
        <StageRoom roomId={ROOM_ID} lang="en" />
      </LanguageProvider>,
    );
    expect(await screen.findByText("Welcome")).toBeTruthy();
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(screen.getByText(ar.majlis.readAlong)).toBeTruthy();
    expect(screen.getByText("123 456").getAttribute("dir")).toBe("ltr");
    const address = shortJoinAddress(window.location.origin);
    expect(screen.getByText(address).tagName).toBe("BDI");
    expect(screen.getByText(address).getAttribute("dir")).toBe("ltr");
  });

  it("turns the back arrow round once, not twice", () => {
    window.history.replaceState(null, "", "/majlis");
    render(
      <LanguageProvider>
        <MajlisHome />
      </LanguageProvider>,
    );
    const back = screen.getByRole("link", { name: ar.common.back });
    let flips = back.querySelectorAll(".flip-rtl").length;
    for (let node: Element | null = back; node; node = node.parentElement) {
      if (node.classList.contains("flip-rtl")) flips += 1;
    }
    expect(flips).toBe(1);
  });

  it("goes back to Home from the Majlis screen", () => {
    window.history.replaceState(null, "", "/majlis");
    render(
      <LanguageProvider>
        <MajlisHome />
      </LanguageProvider>,
    );
    expect(screen.getByRole("link", { name: ar.common.back }).getAttribute("href")).toBe("/home");
  });

  it("keeps the join address left to right inside an Arabic sentence", () => {
    const { container } = render(
      <p>
        <WithAddress text={ar.majlis.scanOrType} address="127.0.0.1:3100/majlis/join" />
      </p>,
    );
    const address = container.querySelector("bdi");
    expect(address?.getAttribute("dir")).toBe("ltr");
    expect(address?.textContent).toBe("127.0.0.1:3100/majlis/join");
    expect(container.textContent).toBe(ar.majlis.scanOrType.replace("{address}", "127.0.0.1:3100/majlis/join"));
    cleanup();
    const { container: plain } = render(<p><WithAddress text="No address here" address="x" /></p>);
    expect(plain.textContent).toBe("No address here");
    expect(plain.querySelector("bdi")).toBeNull();
  });

  it("says in Arabic that the big screen opens from a host page", () => {
    window.history.replaceState(null, "", "/stage");
    render(
      <LanguageProvider>
        <StageStart />
      </LanguageProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(ar.majlis.stageTitle);
    expect(screen.getByText(ar.majlis.stageNoRoom)).toBeTruthy();
    expect(screen.getByRole("link", { name: ar.majlis.backHome }).getAttribute("href")).toBe("/");
    expect(document.documentElement.dir).toBe("rtl");
  });
});

describe("Majlis join card", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    const root = document.documentElement;
    root.removeAttribute("lang");
    root.removeAttribute("dir");
  });

  it("shows each link on one line without its scheme, and copies the whole link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = render(<JoinCard code="123456" codeExpiresAt={null} roomId={ROOM_ID} stageLang="hi" />);
    const join = joinUrl(window.location.origin, "123456");
    const stage = `${window.location.origin}${stagePath(ROOM_ID, "hi")}`;

    for (const [label, full] of [
      ["Join link", join],
      ["Big screen link", stage],
    ]) {
      const shown = full.replace(/^https?:\/\//, "");
      expect(shown).not.toMatch(/^https?:/);
      const value = screen.getByText(shown);
      expect(value.getAttribute("title")).toBe(shown);
      expect(value.closest("[dir]")?.getAttribute("dir")).toBe("auto");
      expect(value.closest("dd")?.previousElementSibling?.textContent).toBe(label);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: `Copy: ${label}` }));
      });
      expect(writeText).toHaveBeenLastCalledWith(full);
    }
    // The card has its own padding, so the rows sit flush.
    expect(container.querySelector("dl")?.closest("section")?.className).toMatch(/flush/);
  });

  it("keeps the links left to right under Arabic labels", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    render(
      <LanguageProvider>
        <JoinCard code="123456" codeExpiresAt={null} roomId={ROOM_ID} stageLang="en" />
      </LanguageProvider>,
    );
    expect(screen.getByText(ar.majlis.joinLink)).toBeTruthy();
    expect(screen.getByText(ar.majlis.stageLink)).toBeTruthy();
    const shown = `${window.location.host}${stagePath(ROOM_ID)}`;
    expect(screen.getByText(shown).closest("[dir]")?.getAttribute("dir")).toBe("auto");
    // The code's digits stay in order, and its line follows the page, so it
    // lines up with its label at the right edge.
    const digits = screen.getByText("123 456");
    expect(digits.getAttribute("dir")).toBe("ltr");
    expect(digits.parentElement?.tagName).toBe("P");
    expect(digits.parentElement?.hasAttribute("dir")).toBe(false);
    expect(screen.getByRole("button", { name: `${ar.common.copy}: ${ar.majlis.joinLink}` })).toBeTruthy();
  });
});

describe("Majlis host time limit", () => {
  function fakeLive(elapsed: { seconds: number }) {
    return {
      getElapsed: () => elapsed.seconds,
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn().mockResolvedValue(undefined),
      resume: vi.fn().mockResolvedValue(undefined),
    } as unknown as LiveCaptioner;
  }
  const running = { state: "listening", activity: "listening", error: null, needsTap: false, endedBy: null } as unknown as LiveSnapshot;
  const atLimit = { state: "stopped", activity: "off", error: null, needsTap: false, endedBy: "max_length" } as unknown as LiveSnapshot;
  const tapped = { state: "stopped", activity: "off", error: null, needsTap: false, endedBy: "stop" } as unknown as LiveSnapshot;

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
    const root = document.documentElement;
    root.removeAttribute("lang");
    root.removeAttribute("dir");
  });

  it("runs for 2 hours and warns in the last 5 minutes, never saying 0 minutes", () => {
    // The texts name 2 hours, so they change with this number.
    expect(HOST_MAX_SECONDS).toBe(2 * 60 * 60);
    expect(HOST_WARN_SECONDS).toBe(5 * 60);
    expect(en.majlis.stoppedAtLimit).toMatch(/2 hour limit/);
    expect(en.majlis.stopsSoon.other).toMatch(/2 hour limit/);
    expect(minutesBeforeStop(0)).toBeNull();
    expect(minutesBeforeStop(30 * 60)).toBeNull();
    expect(minutesBeforeStop(HOST_MAX_SECONDS - 301)).toBeNull();
    expect(minutesBeforeStop(HOST_MAX_SECONDS - 300)).toBe(5);
    expect(minutesBeforeStop(HOST_MAX_SECONDS - 61)).toBe(2);
    expect(minutesBeforeStop(HOST_MAX_SECONDS - 60)).toBe(1);
    expect(minutesBeforeStop(HOST_MAX_SECONDS - 0.5)).toBe(1);
    expect(minutesBeforeStop(HOST_MAX_SECONDS)).toBeNull();
  });

  it("gives the host's microphone the 2 hour limit and no stop for a pause", () => {
    const source = readFileSync(join(__dirname, "..", "app/majlis/_components/HostConsole.tsx"), "utf8");
    expect(source).toMatch(/maxSeconds: HOST_MAX_SECONDS,/);
    expect(source).toMatch(/quietStopSeconds: null,/);
  });

  it("shows the minutes left while listening, from 5 minutes before the stop", async () => {
    vi.useFakeTimers();
    const elapsed = { seconds: HOST_MAX_SECONDS - 400 };
    render(<MicPanel live={fakeLive(elapsed)} snapshot={running} practice={false} onBeforeStart={() => {}} />);
    expect(screen.queryByText(/Listening stops in/)).toBeNull();

    elapsed.seconds = HOST_MAX_SECONDS - 125;
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/^Listening stops in 3 minutes, at the 2 hour limit\./)).toBeTruthy();

    elapsed.seconds = HOST_MAX_SECONDS - 30;
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText(/^Listening stops in 1 minute, at the 2 hour limit\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop listening" })).toBeTruthy();
  });

  it("says it stopped at the limit and offers to start again, but not after a tap on Stop", () => {
    const elapsed = { seconds: HOST_MAX_SECONDS };
    const { rerender } = render(<MicPanel live={fakeLive(elapsed)} snapshot={atLimit} practice={false} onBeforeStart={() => {}} />);
    expect(screen.getByText(en.majlis.stoppedAtLimit)).toBeTruthy();
    expect(screen.queryByText(/Listening stops in/)).toBeNull();
    expect(screen.getByRole("button", { name: "Start listening" })).toBeTruthy();

    rerender(<MicPanel live={fakeLive(elapsed)} snapshot={tapped} practice={false} onBeforeStart={() => {}} />);
    expect(screen.queryByText(en.majlis.stoppedAtLimit)).toBeNull();
  });

  it("counts the minutes with Arabic plural forms", async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    const elapsed = { seconds: HOST_MAX_SECONDS - 170 };
    render(
      <LanguageProvider>
        <MicPanel live={fakeLive(elapsed)} snapshot={running} practice={false} onBeforeStart={() => {}} />
      </LanguageProvider>,
    );
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText(ar.majlis.stopsSoon.few!.replace("{n}", "3"))).toBeTruthy();
    elapsed.seconds = HOST_MAX_SECONDS - 100;
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText(ar.majlis.stopsSoon.two!)).toBeTruthy();
  });
});

describe("Majlis host header", () => {
  it("caps the gradient's glow at 0.8 of the mark's scale", () => {
    expect(angleForLoudness(GROUND_CAP_RMS) / OPEN_ANGLE).toBeCloseTo(0.8, 3);
    // A louder voice gives the gradient no more glow than the cap.
    expect(groundLoudness(0.5)).toBe(GROUND_CAP_RMS);
    expect(angleForLoudness(groundLoudness(1)) / OPEN_ANGLE).toBeCloseTo(0.8, 3);
  });

  it("leaves a quieter voice as it is, and silence silent", () => {
    expect(groundLoudness(0.01)).toBe(0.01);
    expect(groundLoudness(GROUND_CAP_RMS / 2)).toBe(GROUND_CAP_RMS / 2);
    expect(groundLoudness(0)).toBe(0);
  });
});

describe("Majlis join, a wrong code", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("marks the code wrong when no open room has it, and the next digit starts a new code", async () => {
    const codes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        codes.push(JSON.parse(String(init?.body)).code);
        // What the join route answers for a code that matches no open room.
        return Response.json(
          { error: { code: "room_not_found", message: "No open room has this code. Check the code with the host." } },
          { status: 404 },
        );
      }),
    );
    render(
      <LanguageProvider>
        <JoinFlow initialCode={null} />
      </LanguageProvider>,
    );
    for (const digit of "123456") fireEvent.click(screen.getByRole("button", { name: digit }));
    expect(await screen.findByText(en.majlis.joinErrors.not_found)).toBeTruthy();
    const field = screen.getByLabelText(en.majlis.codeLabel) as HTMLInputElement;
    expect(field.getAttribute("aria-invalid")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "7" }));
    expect(field.value).toBe("7");
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(codes).toEqual(["123456"]);
  });
});

describe("Majlis host sender, a room opened again", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("sends again after the room ended, refused a line and opened again", async () => {
    saveHostRoom({
      roomId: ROOM_ID,
      token: "token",
      code: "123456",
      title: null,
      nextSeq: 0,
      stageLang: "en",
      createdAt: "2026-12-14T00:00:00Z",
    });
    let ended = false;
    const sendLines = vi.fn(async (_room: string, _token: string, lines: OutgoingLine[]): Promise<SendLinesResponse> => {
      if (ended) throw new MajlisApiError("The host has ended this room.", 409, "ended");
      return {
        lines: lines.map((item) => line(item.seq, item.ar)),
        delivered: true,
        translated: "all",
        reason: null,
        phones: 2,
        langs: ["en"],
        gap_ms: 0,
      };
    });
    const api = { sendLines };
    const { result, rerender } = renderHook(
      ({ status }: { status: MajlisRoomStatus }) => useHostSender(api, ROOM_ID, "token", status),
      { initialProps: { status: "open" as MajlisRoomStatus } },
    );

    act(() => result.current.push({ ar: "أول", src: "mic" }));
    await waitFor(() => expect(result.current.sent.map((item) => item.ar)).toEqual(["أول"]));

    // The host ends the room, and the next line is refused.
    ended = true;
    rerender({ status: "ended" });
    act(() => result.current.push({ ar: "ثاني", src: "mic" }));
    await waitFor(() => expect(result.current.senderState?.stopped?.code).toBe("ended"));

    // The host opens it again: a new sender, once, and the next line goes.
    ended = false;
    rerender({ status: "open" });
    expect(result.current.senderState?.stopped ?? null).toBeNull();
    act(() => result.current.push({ ar: "ثالث", src: "mic" }));
    await waitFor(() => expect(result.current.sent.map((item) => item.ar)).toEqual(["أول", "ثالث"]));
    const lastCall = sendLines.mock.calls.at(-1) as unknown as [string, string, OutgoingLine[]];
    expect(lastCall[2].map((item) => item.ar)).toEqual(["ثالث"]);
    // The refused line kept its number, so the next line follows it.
    expect(lastCall[2][0].seq).toBe(2);
    expect(hostRoom(ROOM_ID)?.nextSeq).toBe(3);
  });
});

describe("Majlis host, smaller cases", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("does not speak of the speech model in practice mode", () => {
    const live = {
      getElapsed: () => 0,
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn().mockResolvedValue(undefined),
      resume: vi.fn().mockResolvedValue(undefined),
    } as unknown as LiveCaptioner;
    const ready = { state: "stopped", activity: "ready", error: null, needsTap: false, endedBy: null } as unknown as LiveSnapshot;
    render(<MicPanel live={live} snapshot={ready} practice onBeforeStart={() => {}} />);
    expect(screen.getByText(en.majlis.practiceMode)).toBeTruthy();
    expect(screen.queryByText(en.majlis.activity.ready)).toBeNull();
    expect(screen.getByText(en.majlis.activity.off)).toBeTruthy();
    cleanup();

    render(<MicPanel live={live} snapshot={ready} practice={false} onBeforeStart={() => {}} />);
    expect(screen.getByText(en.majlis.activity.ready)).toBeTruthy();
  });

  it("keeps search engines out of the host, big screen and join addresses", () => {
    for (const metadata of [hostMetadata, stageRoomMetadata, joinCodeMetadata]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
    }
  });

  it("sends no clip line after Stop, not even from the last time update", () => {
    // Pausing a real audio element fires one more time update.
    const made: FakeAudio[] = [];
    class FakeAudio extends EventTarget {
      currentTime = 0;
      preload = "";
      constructor(readonly src: string) {
        super();
        made.push(this);
      }
      play() {
        return Promise.resolve();
      }
      pause() {
        this.currentTime += 1;
        this.dispatchEvent(new Event("timeupdate"));
      }
    }
    vi.stubGlobal("Audio", FakeAudio);
    const onLine = vi.fn();
    const { result } = renderHook(() => useClipPlayer({ onLine }));
    act(() =>
      result.current.play({
        url: "blob:clip",
        segments: [
          { start: 0, end: 1, text: "أول" },
          { start: 1, end: 2, text: "ثاني" },
        ],
      }),
    );
    const audio = made[0];
    audio.currentTime = 1.2;
    act(() => {
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(onLine).toHaveBeenCalledTimes(1);

    act(() => result.current.stop());
    expect(onLine).toHaveBeenCalledTimes(1);
    expect(result.current.state.phase).toBe("idle");
  });
});

