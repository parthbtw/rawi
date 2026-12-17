import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { en } from "@/i18n/strings.en";
import { SCREENS } from "@/lib/app/screens";
import type { LiveOptions, LiveSnapshot } from "@/lib/live";
import { takeRecording } from "@/lib/live/handoff";
import { type AudioSource, LiveError, type SourceEvent, type SourceListener } from "@/lib/live/sources/types";
import { getPassport, resetPassportCacheForTests } from "@/lib/passport/store";
import {
  englishStateOf,
  Listen,
  markStateOf,
  meterLoudness,
  notesFor,
  statusOf,
  WAKING_BANNER_MS,
} from "../../app/listen/Listen";
import { CARD_SECONDS } from "../../app/listen/card";
import { FINISH_WAIT_MS, type SendBatch, type SendResult } from "../../app/listen/translation";
import { angleForLoudness, OPEN_ANGLE } from "@/design/mark";
import { build, ROOM } from "../live/audio";
import { answer, FakeService } from "../live/fakeService";

// Listen offers a Voice card only once the card maker is in
// (lib/app/screens.ts). Each test says whether it is.
const ready = vi.hoisted(() => ({}) as Record<string, boolean>);

vi.mock("@/lib/app/screens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app/screens")>();
  type Id = keyof typeof actual.SCREENS;
  const hrefOf = (id: Id): string | null => {
    const forced = ready[id];
    if (forced === undefined) return actual.hrefOf(id);
    return forced ? actual.SCREENS[id].href : null;
  };
  return { ...actual, hrefOf };
});

// What Listen asks of the engine, to see whether it keeps audio.
const asked = vi.hoisted(() => [] as LiveOptions[]);

vi.mock("@/lib/live", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live")>();
  return {
    ...actual,
    useLiveCaptioner: (options: LiveOptions) => {
      asked.push(options);
      return actual.useLiveCaptioner(options);
    },
  };
});

let clock = 0;

class FakeSource implements AudioSource {
  readonly kind = "microphone" as const;
  captureKind: string | null = null;
  listener: SourceListener | null = null;
  async start(listener: SourceListener) {
    this.listener = listener;
    this.captureKind = "worklet";
  }
  async resume() {}
  stop() {}
  emit(event: SourceEvent) {
    this.listener?.(event);
  }
}

async function elapse(ms: number) {
  await act(async () => {
    clock += ms;
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function play(source: FakeSource, audio: Float32Array) {
  const size = 320;
  for (let i = 0; i < audio.length; i += size) {
    await act(async () => {
      clock += 20;
      source.emit({ type: "chunk", samples: audio.slice(i, i + size), sampleRate: 16_000, at: clock });
      await vi.advanceTimersByTimeAsync(20);
    });
  }
}

// Taps Start and answers the session's own health call.
async function start(service: FakeService) {
  fireEvent.click(screen.getByRole("button", { name: en.listen.actions.start }));
  await elapse(0);
  await act(async () => service.healthy());
  await elapse(0);
}

function setup(translate?: SendBatch) {
  const service = new FakeService();
  const sources: FakeSource[] = [];
  const send: SendBatch =
    translate ??
    (async (lines) => ({ ok: true, lines: lines.map((line) => ({ id: line.id, text_en: `English for ${line.id}` })) }));
  render(
    <Listen
      asrUrl={null}
      saved={false}
      translate={send}
      engine={{
        transport: service,
        wakeLock: false,
        now: () => clock,
        createSource: () => {
          const source = new FakeSource();
          sources.push(source);
          return source;
        },
      }}
    />,
  );
  const source = () => {
    const last = sources.at(-1);
    if (last === undefined) throw new Error("No source yet.");
    return last;
  };
  return { service, source };
}

const SPEECH = build([
  { kind: "room", seconds: 1 },
  { kind: "speech", seconds: 2 },
  { kind: "room", seconds: 1 },
]);

beforeEach(() => {
  vi.useFakeTimers();
  clock = 10_000;
  // jsdom has no layout, so the caption list has nothing to scroll.
  if (!("scrollTo" in Element.prototype)) {
    Object.defineProperty(Element.prototype, "scrollTo", { configurable: true, value: () => undefined });
  }
  window.localStorage.clear();
  resetPassportCacheForTests();
  ready.voiceCardNew = true;
  asked.length = 0;
});

afterEach(() => {
  cleanup();
  takeRecording();
  vi.useRealTimers();
});

describe("Listen", () => {
  it("wakes the model as it opens and shows a long wake", async () => {
    const { service } = setup();
    expect(service.healthCalls).toHaveLength(1);
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.waking);
    expect(screen.getByTestId("listen-mark").dataset.state).toBe("loading");
    expect(screen.queryByTestId("listen-note-waking")).toBeNull();
    await elapse(WAKING_BANNER_MS - 1);
    expect(screen.queryByTestId("listen-note-waking")).toBeNull();
    await elapse(1);
    expect(screen.getByTestId("listen-note-waking").textContent).toBe(en.listen.hint.waking);
    await act(async () => service.healthy());
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.ready);
    expect(screen.queryByTestId("listen-note-waking")).toBeNull();
    expect(screen.getByTestId("listen-mark").dataset.state).toBe("open");
    expect(screen.getByTestId("listen-empty")).toBeTruthy();
  });

  it("captions a phrase, adds English and the heritage word, then hands the card over", async () => {
    const { service, source } = setup();
    await act(async () => service.healthy());
    await start(service);
    expect(screen.getByTestId("listen-status").dataset.state).toBe("listening");
    expect(screen.getByTestId("listen-mark").dataset.state).toBe("meter");

    await play(source(), SPEECH);
    expect(service.transcribeCalls).toHaveLength(1);
    await act(async () => answer(service.transcribeCalls[0], "أنا من أهل الظفرة وبخبركم"));
    await elapse(0);

    const [line] = screen.getAllByTestId("listen-line");
    expect(line.querySelector('p[lang="ar"]')?.textContent).toBe("أنا من أهل الظفرة وبخبركم");
    expect(within(line).getByText("English for 0")).toBeTruthy();
    const term = line.querySelector<HTMLElement>("[data-term-id]");
    expect(term?.dataset.termId).toBe("al-dhafra");
    expect(term?.textContent).toBe("الظفرة");

    // The counter waits for the word to reach the passport icon.
    const passport = screen.getByTestId("listen-passport");
    expect(passport.dataset.count).toBe("0");
    await elapse(1_000);
    expect(passport.dataset.count).toBe("1");
    expect(screen.getByText(en.passport.added.replace("{term}", "الظفرة"))).toBeTruthy();
    expect(getPassport().words.map((word) => [word.id, word.sources])).toEqual([["al-dhafra", ["listen"]]]);

    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(0);
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.stopped);
    const save = await vi.waitFor(() => screen.getByRole("link", { name: en.listen.actions.saveCard }));
    expect(save.getAttribute("href")).toBe(SCREENS.voiceCardNew.href);
    save.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(save);
    const card = takeRecording();
    expect(card).not.toBeNull();
    expect(card?.from).toBe("listen");
    expect(card?.modelId).toBe("test-model");
    expect(card?.lines.map((heard) => heard.text)).toEqual(["أنا من أهل الظفرة وبخبركم"]);
    expect(card?.seconds).toBeGreaterThan(1);
    expect(card?.seconds).toBeLessThanOrEqual(60);
  });

  it("keeps the first minute of audio for a Voice card once the card maker is in", () => {
    setup();
    expect(asked.length).toBeGreaterThan(0);
    for (const options of asked) {
      expect(options.keepAudio).toBe(true);
      expect(options.keepSeconds).toBe(CARD_SECONDS);
    }
  });

  it("offers no Voice card and keeps no audio while the card maker is not in", async () => {
    ready.voiceCardNew = false;
    const { service, source } = setup();
    expect(asked.length).toBeGreaterThan(0);
    for (const options of asked) expect(options.keepAudio).toBe(false);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "أنا من أهل الظفرة وبخبركم"));
    await elapse(0);
    expect(screen.getAllByTestId("listen-line")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(2_000);
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.stopped);
    expect(screen.queryByRole("link", { name: en.listen.actions.saveCard })).toBeNull();
    expect(screen.queryByTestId("listen-note-card")).toBeNull();
    expect(screen.getByRole("button", { name: en.listen.actions.startAgain })).toBeTruthy();
    expect(takeRecording()).toBeNull();
    for (const options of asked) expect(options.keepAudio).toBe(false);
  });

  it("goes back to Home", () => {
    setup();
    expect(screen.getByRole("link", { name: en.listen.backHome }).getAttribute("href")).toBe("/home");
  });

  it("lights the living gradient with the voice, as loud as the mark shows it, and rests it on stop", async () => {
    const { service, source } = setup();
    await act(async () => service.healthy());
    await start(service);
    // The gradient's loudness is the --level its root carries.
    const level = () => {
      for (const element of document.querySelectorAll<HTMLElement>('[aria-hidden="true"]')) {
        const value = element.style.getPropertyValue("--level");
        if (value !== "") return Number(value);
      }
      return null;
    };
    await play(
      source(),
      build([
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 1 },
      ]),
    );
    const speaking = level();
    expect(speaking).not.toBeNull();
    expect(speaking as number).toBeGreaterThan(0.2);
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(0);
    expect(level()).toBe(0);
  });

  it("opens the meter with the voice on a quiet phone microphone too", async () => {
    const { service, source } = setup();
    await act(async () => service.healthy());
    await start(service);
    const level = () => {
      for (const element of document.querySelectorAll<HTMLElement>('[aria-hidden="true"]')) {
        const value = element.style.getPropertyValue("--level");
        if (value !== "") return Number(value);
      }
      return null;
    };
    // A microphone 18 dB quieter than the one above, in a quiet room: the
    // voice peaks near -40 dB, far under the meter's -12 dB ceiling, yet it
    // stands 35 dB over the room.
    const quiet = 10 ** (-18 / 20);
    let highest = 0;
    const audio = build(
      [
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 1, gain: quiet },
      ],
      16_000,
      1,
      ROOM * 10 ** (-15 / 20),
    );
    const size = 320;
    for (let i = 0; i < audio.length; i += size) {
      await act(async () => {
        clock += 20;
        source().emit({ type: "chunk", samples: audio.slice(i, i + size), sampleRate: 16_000, at: clock });
        await vi.advanceTimersByTimeAsync(20);
      });
      highest = Math.max(highest, level() ?? 0);
    }
    expect(highest).toBeGreaterThan(0.9);
  });

  it("collects a word only the first time it is heard", async () => {
    const { service, source } = setup();
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "كنا نسكن في ليوا"));
    await elapse(1_000);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[1], "ليوا بعيدة"));
    await elapse(1_000);
    expect(screen.getByTestId("listen-passport").dataset.count).toBe("1");
    const lines = screen.getAllByTestId("listen-line");
    expect(lines).toHaveLength(2);
    // Both lines mark the word; only the first lit it up as new.
    expect(lines[0].querySelectorAll("[data-term-id=liwa]")).toHaveLength(1);
    expect(lines[1].querySelectorAll("[data-term-id=liwa]")).toHaveLength(1);
  });

  it("asks for a tap when the phone stopped the microphone, and the tap listens again", async () => {
    const { service, source } = setup();
    await act(async () => service.healthy());
    await start(service);
    const first = source();
    await play(first, SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم ورحمة الله"));
    await elapse(0);

    // A call or a locked screen ended the microphone for good.
    await act(async () => first.emit({ type: "interrupted", final: true }));
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.paused);
    expect(screen.queryByRole("button", { name: en.listen.actions.stop })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.keepListening }));
    await elapse(0);

    // The tap opened a new microphone, and captions go on in the same session.
    const second = source();
    expect(second).not.toBe(first);
    expect(screen.getByTestId("listen-status").dataset.state).toBe("listening");
    expect(screen.queryByRole("button", { name: en.listen.actions.keepListening })).toBeNull();
    await play(second, SPEECH);
    expect(service.transcribeCalls).toHaveLength(2);
    await act(async () => answer(service.transcribeCalls[1], "أنا من أهل الظفرة"));
    await elapse(0);
    expect(screen.getAllByTestId("listen-line").map((line) => line.querySelector('p[lang="ar"]')?.textContent)).toEqual([
      "السلام عليكم ورحمة الله",
      "أنا من أهل الظفرة",
    ]);
  });

  it("drops the English an old session still waits for when Start again begins a new one", async () => {
    const calls: { signal: AbortSignal; resolve: (result: SendResult) => void }[] = [];
    const send = vi.fn<SendBatch>(
      (_lines, signal) =>
        new Promise<SendResult>((resolve) => {
          calls.push({ signal, resolve });
        }),
    );
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم"));
    await elapse(0);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[1], "أنا من الظفرة"));
    await elapse(0);
    // One request at a time: the second line waits behind the first.
    expect(send).toHaveBeenCalledTimes(1);

    // Stop asks for the waiting line at once, beside the first request.
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(0);
    expect(send).toHaveBeenCalledTimes(2);
    fireEvent.click(await vi.waitFor(() => screen.getByRole("button", { name: en.listen.actions.startAgain })));
    await elapse(0);
    expect(calls[0].signal.aborted).toBe(true);
    expect(calls[1].signal.aborted).toBe(true);

    // The old requests answering late send nothing more for the old lines.
    await act(async () => calls[0].resolve({ ok: true, lines: [{ id: 0, text_en: "Peace be upon you" }] }));
    await act(async () => calls[1].resolve({ ok: false, code: "network" }));
    await elapse(30_000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("gives every line on screen at Stop its English, or says it has none, within seconds", async () => {
    const calls: ((result: SendResult) => void)[] = [];
    const send = vi.fn<SendBatch>(() => new Promise<SendResult>((resolve) => calls.push(resolve)));
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم"));
    await elapse(0);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[1], "أنا من الظفرة"));
    await elapse(0);
    // The first line's English has no answer yet, so the second waits.
    expect(send).toHaveBeenCalledTimes(1);

    // Stop asks for the waiting line at once.
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(0);
    expect(send).toHaveBeenCalledTimes(2);
    await act(async () => calls[1]({ ok: true, lines: [{ id: 1, text_en: "I am from Al Dhafra" }] }));
    await elapse(0);
    const lines = screen.getAllByTestId("listen-line");
    expect(lines.map((line) => line.dataset.english)).toEqual(["pending", "ready"]);

    // A few seconds after Stop, the line still without English says so
    // instead of keeping its grey bars.
    await elapse(FINISH_WAIT_MS - 1);
    expect(lines[0].dataset.english).toBe("pending");
    await elapse(1);
    expect(lines[0].dataset.english).toBe("failed");
    expect(within(lines[0]).getByText(en.caption.translationFailed)).toBeTruthy();

    // English that comes later still takes the note's place.
    await act(async () => calls[0]({ ok: true, lines: [{ id: 0, text_en: "Peace be upon you" }] }));
    await elapse(0);
    expect(lines[0].dataset.english).toBe("ready");
    expect(within(lines[0]).getByText("Peace be upon you")).toBeTruthy();
  });

  it("asks again for English as soon as the phone is back online", async () => {
    const send = vi
      .fn<SendBatch>()
      .mockResolvedValueOnce({ ok: false, code: "network" })
      .mockImplementation(async (lines) => ({
        ok: true,
        lines: lines.map((line) => ({ id: line.id, text_en: `English for ${line.id}` })),
      }));
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم"));
    await elapse(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("listen-note-english").textContent).toBe(en.listen.hint.englishOffline);

    // Well before the offline wait is over.
    await act(async () => window.dispatchEvent(new Event("online")));
    await elapse(0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(within(screen.getAllByTestId("listen-line")[0]).getByText("English for 0")).toBeTruthy();
  });

  it("asks for the English of all the lines of one piece in one request", async () => {
    const send = vi.fn<SendBatch>(async (lines) => ({
      ok: true,
      lines: lines.map((line) => ({ id: line.id, text_en: `English for ${line.id}` })),
    }));
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () =>
      answer(service.transcribeCalls[0], [
        { id: 0, start: 0, end: 1, text: "السلام عليكم ورحمة الله" },
        { id: 1, start: 1, end: 2, text: "أنا من أهل الظفرة" },
      ]),
    );
    await elapse(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].map((line) => line.text)).toEqual([
      "السلام عليكم ورحمة الله",
      "أنا من أهل الظفرة",
    ]);
    const lines = screen.getAllByTestId("listen-line");
    expect(lines).toHaveLength(2);
    expect(within(lines[0]).getByText("English for 0")).toBeTruthy();
    expect(within(lines[1]).getByText("English for 1")).toBeTruthy();
  });

  it("keeps the English space while it waits, and drops English the server cannot give", async () => {
    const send = vi.fn<SendBatch>(async () => ({ ok: false, code: "translation_unavailable" }));
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم"));
    await elapse(0);
    const [line] = screen.getAllByTestId("listen-line");
    expect(line.querySelectorAll("p")).toHaveLength(1);
    expect(screen.getByTestId("listen-note-english").textContent).toBe(en.listen.hint.englishUnavailable);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("says why English stopped once the day's budget is used up, and the captions carry on", async () => {
    const send = vi.fn<SendBatch>(async () => ({ ok: false, code: "daily_limit", retryAfterMs: 60_000 }));
    const { service, source } = setup(send);
    await act(async () => service.healthy());
    await start(service);
    await play(source(), SPEECH);
    await act(async () => answer(service.transcribeCalls[0], "السلام عليكم"));
    await elapse(0);
    const [line] = screen.getAllByTestId("listen-line");
    expect(line.querySelectorAll("p")).toHaveLength(1);
    expect(screen.getByTestId("listen-note-english").textContent).toBe(en.listen.hint.englishSpent);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("shows saved captions as placeholders and collects nothing from them", async () => {
    const sources: FakeSource[] = [];
    render(
      <Listen
        asrUrl={null}
        saved
        translate={async (lines) => ({ ok: true, lines: lines.map((line) => ({ id: line.id, text_en: "E" })) })}
        engine={{
          wakeLock: false,
          now: () => clock,
          createSource: () => {
            const source = new FakeSource();
            sources.push(source);
            return source;
          },
        }}
      />,
    );
    expect(screen.getByTestId("listen-note-saved").textContent).toBe(en.listen.hint.savedCaptions);
    await elapse(400);
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.start }));
    await elapse(400);
    for (let phrase = 0; phrase < 2; phrase += 1) {
      await play(sources[0], SPEECH);
      await elapse(1_000);
    }
    const lines = screen.getAllByTestId("listen-line");
    expect(lines).toHaveLength(2);
    expect(lines[1].querySelector("[data-term-id=al-dhafra]")).not.toBeNull();
    await elapse(1_000);
    expect(screen.getByTestId("listen-passport").dataset.count).toBe("0");
    // Placeholder lines never make a Voice card.
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.stop }));
    await elapse(2_000);
    expect(screen.getByRole("button", { name: en.listen.actions.startAgain })).toBeTruthy();
    expect(screen.queryByRole("link", { name: en.listen.actions.saveCard })).toBeNull();
    expect(screen.queryByTestId("listen-note-card")).toBeNull();
  });

  it("shows what went wrong when the microphone is blocked", async () => {
    const service = new FakeService();
    render(
      <Listen
        asrUrl={null}
        saved={false}
        engine={{
          transport: service,
          wakeLock: false,
          now: () => clock,
          createSource: () => ({
            kind: "microphone",
            captureKind: null,
            start: async () => {
              throw new LiveError("permission_denied");
            },
            resume: async () => {},
            stop: () => {},
          }),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: en.listen.actions.start }));
    await elapse(0);
    expect(screen.getByTestId("listen-status").textContent).toBe(en.listen.status.error);
    expect(screen.getByRole("alert").textContent).toContain(en.listen.errors.permission_denied);
    expect(screen.getByRole("alert").textContent).toContain(en.listen.errorHelp.permission_denied);
    expect(screen.getByRole("button", { name: en.listen.actions.tryAgain })).toBeTruthy();
  });
});

function snapshot(patch: Partial<LiveSnapshot>): LiveSnapshot {
  return {
    state: "idle",
    activity: "off",
    service: null,
    serviceSince: null,
    lines: [],
    missed: [],
    pending: [],
    phrase: null,
    error: null,
    endedBy: null,
    noSignal: false,
    needsTap: false,
    wakeLock: "off",
    modelId: null,
    ...patch,
  } as LiveSnapshot;
}

describe("Listen helpers", () => {
  it("shrinks the meter on a short screen, such as a phone on its side", async () => {
    const listeners = new Set<() => void>();
    let short = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      media: query,
      get matches() {
        return query === "(max-height: 499px)" && short;
      },
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));
    try {
      setup();
      const width = () => screen.getByTestId("listen-mark").querySelector("svg")?.getAttribute("width");
      expect(width()).toBe("64");
      // Turned upright again.
      short = false;
      await act(async () => {
        for (const listener of listeners) listener();
      });
      expect(width()).toBe("148");
      cleanup();
      expect(listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("gives the mark the voice above the room: flat for the room, open for a voice 30 dB over it", () => {
    expect(meterLoudness(0)).toBe(0);
    expect(angleForLoudness(meterLoudness(1))).toBeCloseTo(OPEN_ANGLE, 5);
    expect(angleForLoudness(meterLoudness(0.5))).toBeCloseTo(OPEN_ANGLE / 2, 5);
    expect(angleForLoudness(meterLoudness(3))).toBeCloseTo(OPEN_ANGLE, 5);
  });

  it("makes the mark a meter only while the microphone is open", () => {
    expect(markStateOf({ state: "listening", activity: "hearing" })).toBe("meter");
    expect(markStateOf({ state: "starting", activity: "starting" })).toBe("loading");
    expect(markStateOf({ state: "idle", activity: "waking" })).toBe("loading");
    expect(markStateOf({ state: "error", activity: "error" })).toBe("folded");
    expect(markStateOf({ state: "idle", activity: "no_connection" })).toBe("folded");
    expect(markStateOf({ state: "idle", activity: "ready" })).toBe("open");
  });

  it("says Stopped once a session has run", () => {
    expect(statusOf(snapshot({ state: "stopped", activity: "ready" }))).toBe("ready");
    expect(statusOf(snapshot({ state: "stopped", activity: "ready", endedBy: "stop" }))).toBe("stopped");
    expect(statusOf(snapshot({ state: "listening", activity: "captioning" }))).toBe("listening");
  });

  it("shows English, a waiting space, a failure, or nothing", () => {
    expect(englishStateOf({ status: "done", text: "Hi" }, "unavailable")).toBe("ready");
    expect(englishStateOf({ status: "waiting" }, "unavailable")).toBe("none");
    expect(englishStateOf({ status: "failed" }, "working")).toBe("failed");
    expect(englishStateOf(undefined, "limited")).toBe("pending");
  });

  it("puts the banners that matter most first", () => {
    const plural = (forms: { other: string }, n: number) => forms.other.replace("{n}", String(n));
    const notes = notesFor({
      t: en,
      plural,
      snapshot: snapshot({
        state: "listening",
        activity: "no_connection",
        service: "waking",
        noSignal: true,
        wakeLock: "refused",
        lines: [{ id: 0, piece: 0, start: 0, end: 1, text: "x", arrivedAt: 0 }],
      }),
      saved: true,
      running: true,
      health: "offline",
      cardReady: false,
      elapsed: 10,
      wakingLong: true,
    });
    expect(notes.map((note) => note.key)).toEqual(["signal", "connection", "waking", "saved", "screen", "english"]);
    expect(notes[1].text).toBe(en.listen.hint.noConnectionListening);
    expect(notes[1].tone).toBe("offline");
  });

  it("says why a session ended and that a card keeps the first minute", () => {
    const plural = (forms: { one?: string; other: string }, n: number) =>
      (n === 1 && forms.one ? forms.one : forms.other).replace("{n}", String(n));
    const notes = notesFor({
      t: en,
      plural,
      snapshot: snapshot({ state: "stopped", activity: "ready", endedBy: "no_speech" }),
      saved: false,
      running: false,
      health: "working",
      cardReady: true,
      elapsed: 75,
      wakingLong: false,
    });
    expect(notes.map((note) => note.text)).toEqual([
      "Stopped after 2 minutes without speech.",
      en.listen.hint.cardFirstMinute,
    ]);
    const atOneMinute = notesFor({
      t: en,
      plural,
      snapshot: snapshot({ state: "stopped", activity: "ready" }),
      saved: false,
      running: false,
      health: "working",
      cardReady: true,
      elapsed: 60,
      wakingLong: false,
    });
    expect(atOneMinute).toEqual([]);
  });
});
