import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HomePill,
  PROBLEM_SHOWN_MS,
  RECORDER_MAX_SECONDS,
  RECORDING_GOES_TO,
} from "@/components/app/HomePill";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { SCREENS } from "@/lib/app/screens";
import { takeRecording } from "@/lib/live/handoff";
import type { LiveOptions, LiveSnapshot, LoudnessFrame } from "@/lib/live";

// The recorder in Home's floating pill (brief Part 4, item 10). The live
// engine needs a real microphone, so a stand-in plays its part here: it
// records what the pill asks of it, and the test moves it from state to
// state. The browser test with a fake microphone runs the real engine.

const ready = vi.hoisted(() => ({ listen: true, voiceCardNew: true }));
const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@/lib/app/screens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app/screens")>();
  type Id = keyof typeof actual.SCREENS;
  const hrefOf = (id: Id): string | null => {
    const forced = (ready as Record<string, boolean>)[id];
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
  useRouter: () => ({ push: router.push, back: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));

const SILENT: LoudnessFrame = { level: 0, glow: 0, rms: 0, db: -100, roomDb: -100, speaking: false };

function initialSnapshot(): LiveSnapshot {
  return {
    state: "idle",
    activity: "off",
    error: null,
    source: null,
    service: "idle",
    serviceSince: null,
    modelId: null,
    phrase: null,
    pending: [],
    lines: [],
    missed: [],
    pieces: [],
    delay: { count: 0, medianMs: null, p90Ms: null, maxMs: null },
    wakeLock: "off",
    noSignal: false,
    needsTap: false,
    endedBy: null,
    captureKind: null,
  } as unknown as LiveSnapshot;
}

class StandInEngine {
  options: LiveOptions;
  snapshot = initialSnapshot();
  elapsed = 0;
  recording: Blob | null = null;
  calls: string[] = [];
  private listeners = new Set<() => void>();
  private loudness = new Set<(frame: LoudnessFrame) => void>();

  constructor(options: LiveOptions) {
    this.options = options;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.snapshot;
  onLoudness = (listener: (frame: LoudnessFrame) => void) => {
    this.loudness.add(listener);
    return () => {
      this.loudness.delete(listener);
    };
  };
  getElapsed = () => this.elapsed;
  getRecording = () => this.recording;
  warmUp = () => {
    this.calls.push("warmUp");
  };
  start = () => {
    this.calls.push("start");
    this.set({ state: "starting", activity: "starting" });
    return Promise.resolve();
  };
  stop = () => {
    this.calls.push("stop");
    this.set({ state: "stopping", activity: "finishing" });
    return new Promise<never>(() => {});
  };

  set(change: Partial<LiveSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }
  frame(rms: number) {
    for (const listener of this.loudness) listener({ ...SILENT, rms });
  }
}

vi.mock("@/lib/live", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live")>();
  return {
    ...actual,
    savedCaptionsTransport: () => ({ saved: true }),
    useLiveCaptioner: (options: LiveOptions) => useEngine(options),
    useLiveSnapshot: (engine: StandInEngine) => useSyncExternalStore(engine.subscribe, engine.getSnapshot),
    useLoudness: (engine: StandInEngine, onFrame: (frame: LoudnessFrame) => void) => {
      useEffect(() => engine.onLoudness(onFrame), [engine, onFrame]);
    },
  };
});

// One stand-in per mounted pill, kept for the test to drive.
const made = new Map<string, StandInEngine>();
function useEngine(options: LiveOptions): StandInEngine {
  let engine = made.get("pill");
  if (!engine) {
    engine = new StandInEngine(options);
    made.set("pill", engine);
  }
  return engine;
}

function engine(): StandInEngine {
  const found = made.get("pill");
  if (!found) throw new Error("No engine was made");
  return found;
}

function wav(seconds: number): Blob {
  return new Blob([new Uint8Array(44 + seconds * 32_000)], { type: "audio/wav" });
}

function renderPill(props: { asrUrl?: string | null; savedCaptions?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <HomePill asrUrl={props.asrUrl ?? "https://speech.example"} savedCaptions={props.savedCaptions ?? false} />
    </LanguageProvider>,
  );
}

function pill() {
  return screen.getByRole("navigation", { name: "Main" });
}

beforeEach(() => {
  ready.listen = true;
  ready.voiceCardNew = true;
});

afterEach(() => {
  cleanup();
  made.clear();
  router.push.mockReset();
  takeRecording();
  vi.useRealTimers();
});

describe("the pill before Listen is finished", () => {
  it("keeps the mark as a link and makes no recorder", () => {
    ready.listen = false;
    renderPill();
    const mark = within(pill()).getByRole("link", { name: "Record" });
    expect(mark.getAttribute("href")).toBe("/clip");
    expect(made.size).toBe(0);
  });

  it("waits for the screen a recording goes to as well", () => {
    ready.voiceCardNew = false;
    renderPill();
    expect(within(pill()).getByRole("link", { name: "Record" })).toBeTruthy();
    expect(made.size).toBe(0);
  });
});

describe("the recorder in the pill", () => {
  it("does nothing until the mark is tapped: no wake, no microphone", () => {
    renderPill();
    expect(within(pill()).getByRole("button", { name: "Record" })).toBeTruthy();
    expect(engine().calls).toEqual([]);
  });

  it("keeps the audio, stops at a minute, and uses saved captions where the service is out of reach", () => {
    renderPill({ savedCaptions: true });
    expect(engine().options).toMatchObject({ keepAudio: true, maxSeconds: RECORDER_MAX_SECONDS });
    expect(RECORDER_MAX_SECONDS).toBe(60);
    expect(engine().options.transport).toEqual({ saved: true });
  });

  it("asks the speech service itself when it can reach it", () => {
    renderPill({ asrUrl: "https://speech.example", savedCaptions: false });
    expect(engine().options.asrUrl).toBe("https://speech.example");
    expect(engine().options.transport).toBeUndefined();
  });

  it("starts the microphone inside the tap and grows into the recorder", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    // Still inside the tap: iPhone Safari needs the audio started there.
    expect(engine().calls).toEqual(["start"]);
    // The recorder grows at once and waits while the phone asks for the
    // microphone: its mark loads and Stop takes no taps yet.
    expect(screen.getByText("Starting the microphone")).toBeTruthy();
    const stop = within(pill()).getByRole("button", { name: "Stop recording" });
    expect(stop.getAttribute("aria-disabled")).toBe("true");
    act(() => engine().set({ state: "listening", activity: "listening", service: "ready" }));
    expect(within(pill()).getByRole("button", { name: "Stop recording" }).getAttribute("aria-disabled")).not.toBe("true");
    expect(screen.queryByText("Starting the microphone")).toBeNull();
  });

  it("runs the time while the microphone is open", () => {
    vi.useFakeTimers();
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "listening" }));
    engine().elapsed = 3.6;
    act(() => vi.advanceTimersByTime(300));
    // The timer reads out its time; the digits roll on screen.
    expect(within(pill()).getByText("Recording, 3 seconds")).toBeTruthy();
  });

  it("says when the model is still waking, so the person keeps talking", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "waking", service: "waking" }));
    expect(screen.getByText("Waking the speech model")).toBeTruthy();
  });

  it("hands the recording to the Voice card maker once the last captions are in", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "hearing", service: "ready", modelId: "rawi-test" }));
    fireEvent.click(within(pill()).getByRole("button", { name: "Stop recording" }));
    expect(engine().calls).toEqual(["start", "stop"]);
    expect(screen.getByText("Finishing the last captions")).toBeTruthy();
    // While the last captions come, the recorder waits and Stop takes no taps.
    const stop = within(pill()).getByRole("button", { name: "Stop recording" });
    expect(stop.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(stop);
    expect(engine().calls).toEqual(["start", "stop"]);
    expect(router.push).not.toHaveBeenCalled();

    const audio = wav(5);
    engine().recording = audio;
    engine().elapsed = 5;
    act(() =>
      engine().set({
        state: "stopped",
        activity: "ready",
        endedBy: "stop",
        lines: [
          { id: 0, piece: 0, start: 0.4, end: 2.1, text: "كان أبوي يربي الهجن", arrivedAt: 10 },
          { id: 1, piece: 1, start: 2.6, end: 4.8, text: "في الظفرة", arrivedAt: 20 },
        ],
      }),
    );
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(SCREENS[RECORDING_GOES_TO].href);
    expect(SCREENS[RECORDING_GOES_TO].href).toBe("/card/new");
    const handed = takeRecording();
    expect(handed).toEqual({
      lines: [
        { id: 0, start: 0.4, end: 2.1, text: "كان أبوي يربي الهجن" },
        { id: 1, start: 2.6, end: 4.8, text: "في الظفرة" },
      ],
      audio,
      seconds: 5,
      modelId: "rawi-test",
      from: "home",
    });
  });

  it("hands over once only, even when the page draws again", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "hearing" }));
    engine().recording = wav(3);
    engine().elapsed = 3;
    act(() => engine().set({ state: "stopped", endedBy: "max_length" }));
    act(() => engine().set({ service: "ready" }));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it("drops a recording stopped within its first second", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "listening" }));
    engine().recording = wav(0);
    engine().elapsed = 0.4;
    act(() => engine().set({ state: "stopped", endedBy: "stop" }));
    expect(router.push).not.toHaveBeenCalled();
    expect(takeRecording()).toBeNull();
    expect(within(pill()).getByRole("button", { name: "Record" })).toBeTruthy();
  });

  it("finishes by itself when the phone paused the microphone for good", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "hearing" }));
    act(() => engine().set({ state: "interrupted", activity: "paused" }));
    expect(screen.getByText("Paused by the phone")).toBeTruthy();
    expect(engine().calls).toEqual(["start"]);
    act(() => engine().set({ needsTap: true }));
    expect(engine().calls).toEqual(["start", "stop"]);
  });

  it("says why it could not start, for a while, and gives the mark back", () => {
    vi.useFakeTimers();
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "error", activity: "error", error: "permission_denied" }));
    expect(screen.getByText("The microphone is blocked for this site.")).toBeTruthy();
    expect(within(pill()).getByRole("button", { name: "Record" })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(PROBLEM_SHOWN_MS + 10));
    expect(screen.queryByText("The microphone is blocked for this site.")).toBeNull();
    // A new tap is a new attempt: its problem shows again.
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "error", activity: "error", error: "permission_denied" }));
    expect(screen.getByText("The microphone is blocked for this site.")).toBeTruthy();
  });

  it("moves the focus to Stop and back, for someone using a keyboard", () => {
    renderPill();
    const mark = within(pill()).getByRole("button", { name: "Record" });
    mark.focus();
    fireEvent.click(mark);
    act(() => engine().set({ state: "listening", activity: "listening" }));
    expect(document.activeElement).toBe(within(pill()).getByRole("button", { name: "Stop recording" }));
    act(() => engine().set({ state: "error", activity: "error", error: "audio_failed" }));
    expect(document.activeElement).toBe(within(pill()).getByRole("button", { name: "Record" }));
  });

  it("leaves the focus alone when the page opens", () => {
    renderPill();
    expect(document.activeElement).toBe(document.body);
  });

  it("feeds the voice to the mark in the recorder", () => {
    renderPill();
    fireEvent.click(within(pill()).getByRole("button", { name: "Record" }));
    act(() => engine().set({ state: "listening", activity: "hearing" }));
    // The mark's handle maps the loudness itself; a frame must not throw
    // and must reach a listener while the recorder shows.
    expect(() => engine().frame(0.05)).not.toThrow();
  });
});
