import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveCaptioner, type LiveLine, type LiveOptions } from "@/lib/live/captioner";
import {
  LiveError,
  type AudioSource,
  type SourceEvent,
  type SourceListener,
} from "@/lib/live/sources/types";
import { decodeWav } from "../../e2e/wav";
import { build } from "./audio";
import { answer, FakeService } from "./fakeService";

let clock = 0;

class FakeSource implements AudioSource {
  readonly kind: "microphone" | "clip";
  captureKind: string | null = null;
  listener: SourceListener | null = null;
  stopped = false;
  resumes = 0;
  private readonly failWith: Error | null;

  constructor(kind: "microphone" | "clip", failWith: Error | null = null) {
    this.kind = kind;
    this.failWith = failWith;
  }

  async start(listener: SourceListener) {
    if (this.failWith) throw this.failWith;
    this.listener = listener;
    this.captureKind = "worklet";
  }

  async resume() {
    this.resumes += 1;
  }

  stop() {
    this.stopped = true;
  }

  emit(event: SourceEvent) {
    this.listener?.(event);
  }
}

function setup(options: Partial<LiveOptions> = {}, failWith: Error | null = null) {
  const service = new FakeService();
  const sources: FakeSource[] = [];
  const captioner = createLiveCaptioner({
    asrUrl: null,
    transport: service,
    wakeLock: false,
    now: () => clock,
    createSource: (request) => {
      const source = new FakeSource(request.kind, failWith);
      sources.push(source);
      return source;
    },
    ...options,
  });
  const lines: LiveLine[] = [];
  captioner.onLine((line) => lines.push(line));
  const source = () => {
    const last = sources.at(-1);
    if (!last) throw new Error("No source yet.");
    return last;
  };
  return { service, sources, captioner, lines, source };
}

// Plays audio into the source in 20 ms chunks, moving the clock and the
// timers on with it, as a microphone would.
async function play(source: FakeSource, audio: Float32Array, sampleRate = 16_000) {
  const size = Math.round(sampleRate / 50);
  for (let i = 0; i < audio.length; i += size) {
    clock += (1000 * Math.min(size, audio.length - i)) / sampleRate;
    source.emit({ type: "chunk", samples: audio.slice(i, i + size), sampleRate, at: clock });
    await vi.advanceTimersByTimeAsync(20);
  }
}

async function elapse(ms: number) {
  clock += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

async function startReady(setupResult: ReturnType<typeof setup>) {
  await setupResult.captioner.start();
  setupResult.service.healthy();
  await elapse(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 10_000;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LiveCaptioner", () => {
  it("turns each phrase into caption lines placed in session time", async () => {
    const live = setup();
    const { service, captioner, lines, source } = live;
    await captioner.start();
    expect(captioner.getSnapshot().state).toBe("listening");
    expect(captioner.getSnapshot().service).toBe("waking");
    service.healthy();
    await elapse(0);
    expect(captioner.getSnapshot().service).toBe("ready");
    expect(captioner.getSnapshot().modelId).toBe("test-model");

    await play(
      source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(service.transcribeCalls).toHaveLength(1);
    const wav = decodeWav(Buffer.from(await service.transcribeCalls[0].audio.arrayBuffer()));
    expect(wav.sampleRate).toBe(16_000);
    expect(wav.channels).toBe(1);
    const [phrase] = captioner.getSnapshot().pending;
    expect(phrase.status).toBe("sending");
    expect(wav.samples.length).toBe(Math.round((phrase.end - phrase.start) * 16_000));

    answer(service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: 1.4, text: " السلام عليكم " },
      { id: 1, start: 1.5, end: 2.3, text: "شحالكم" },
    ]);
    await elapse(0);
    expect(lines.map((line) => line.text)).toEqual(["السلام عليكم", "شحالكم"]);
    expect(lines.map((line) => line.id)).toEqual([0, 1]);
    expect(lines[0].start).toBeCloseTo(phrase.start + 0.3, 5);
    expect(lines[1].end).toBeCloseTo(phrase.start + 2.3, 5);
    expect(captioner.getSnapshot().lines).toEqual(lines);
    expect(captioner.getSnapshot().pending).toEqual([]);
  });

  it("shows that someone is talking before their phrase is cut", async () => {
    const live = setup();
    await startReady(live);
    const audio = build([
      { kind: "room", seconds: 1 },
      { kind: "speech", seconds: 2 },
      { kind: "room", seconds: 1 },
    ]);
    await play(live.source(), audio.subarray(0, 2 * 16_000));
    const talking = live.captioner.getSnapshot().phrase;
    expect(talking).not.toBeNull();
    expect(talking?.start).toBeGreaterThan(0.6);
    expect(talking?.start).toBeLessThan(1);
    expect(live.captioner.getLevel()).toBeGreaterThan(0.2);
    await play(live.source(), audio.subarray(2 * 16_000));
    expect(live.captioner.getSnapshot().phrase).toBeNull();
    expect(live.captioner.getSnapshot().pending).toHaveLength(1);
    expect(live.captioner.getLevel()).toBeLessThan(0.05);
  });

  it("measures the delay from the end of the speech to the caption", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 0.6 },
      ]),
    );
    await elapse(700);
    answer(live.service.transcribeCalls[0], "مرحبا");
    await elapse(0);
    const { pieces, delay } = live.captioner.getSnapshot();
    const [report] = pieces;
    expect(report.ok).toBe(true);
    expect(report.waited).toBe(false);
    // The phrase ends at 3.0 s; the cut comes after a pause of 0.5 s.
    expect(report.pauseWaitMs).toBeGreaterThanOrEqual(480);
    expect(report.pauseWaitMs).toBeLessThanOrEqual(600);
    expect(report.queueMs).toBe(0);
    expect(report.delayMs).toBeCloseTo(
      report.pauseWaitMs + (report.queueMs ?? 0) + (report.requestMs ?? 0),
      5,
    );
    expect(delay.count).toBe(1);
    expect(delay.medianMs).toBe(report.delayMs);
  });

  it("joins the words heard twice when a long phrase was cut without a pause", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 14 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(live.service.transcribeCalls).toHaveLength(2);
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: 6, text: "كان أبوي يقول" },
      { id: 1, start: 6.1, end: 12.4, text: "ذهبنا إلى السوق واشترينا السم" },
    ]);
    await elapse(0);
    // The last line waits for the next piece, which heard its end too.
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق واشترينا",
      "السمك والرطب",
    ]);
    expect(live.lines[1].piece).toBe(0);
    expect(live.lines[2].piece).toBe(1);
  });

  it("sends the open phrase on stop and waits for its caption", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1.5 },
      ]),
    );
    const done = live.captioner.stop();
    await elapse(0);
    expect(live.captioner.getSnapshot().state).toBe("stopping");
    expect(live.source().stopped).toBe(true);
    answer(live.service.transcribeCalls[0], "خلصنا");
    const result = await done;
    expect(result.lines.map((line) => line.text)).toEqual(["خلصنا"]);
    expect(result.seconds).toBeCloseTo(2.5, 5);
    expect(result.audio).toBeNull();
    expect(live.captioner.getSnapshot().state).toBe("stopped");
    expect(live.captioner.getSnapshot().endedBy).toBe("stop");
  });

  it("keeps the session audio when asked, and stops by itself at the longest length", async () => {
    const live = setup({ keepAudio: true, maxSeconds: 3 });
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 4 }]));
    await elapse(0);
    const snapshot = live.captioner.getSnapshot();
    expect(snapshot.state).toBe("stopped");
    expect(snapshot.endedBy).toBe("max_length");
    const recording = live.captioner.getRecording();
    expect(recording).not.toBeNull();
    const wav = decodeWav(Buffer.from(await (recording as Blob).arrayBuffer()));
    expect(wav.samples.length).toBe(3 * 16_000);
  });

  it("notices when the audio stops, waits for it, then asks for a tap", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1 },
      ]),
    );
    // The screen locks: no more audio.
    await elapse(2_000);
    let snapshot = live.captioner.getSnapshot();
    expect(snapshot.state).toBe("interrupted");
    expect(snapshot.needsTap).toBe(false);
    expect(live.source().resumes).toBe(1);
    // The phrase cut off by the lock is sent as it is.
    expect(live.service.transcribeCalls).toHaveLength(1);
    await elapse(2_000);
    expect(live.captioner.getSnapshot().needsTap).toBe(true);

    await live.captioner.resume();
    snapshot = live.captioner.getSnapshot();
    expect(live.sources).toHaveLength(2);
    expect(live.sources[0].stopped).toBe(true);
    expect(snapshot.state).toBe("listening");
    expect(snapshot.needsTap).toBe(false);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(live.service.transcribeCalls).toHaveLength(2);
  });

  it("goes back to listening when the audio comes back by itself", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    live.source().emit({ type: "interrupted", final: false });
    expect(live.captioner.getSnapshot().state).toBe("interrupted");
    await play(live.source(), build([{ kind: "room", seconds: 0.5 }]));
    expect(live.captioner.getSnapshot().state).toBe("listening");
    expect(live.captioner.getSnapshot().needsTap).toBe(false);
  });

  it("asks for a tap at once when the microphone ended for good", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    live.source().emit({ type: "interrupted", final: true });
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "interrupted", needsTap: true });
  });

  it("reports a refused microphone, a page without https and a missing service", async () => {
    const refused = setup({}, new LiveError("permission_denied"));
    await refused.captioner.start();
    expect(refused.captioner.getSnapshot()).toMatchObject({
      state: "error",
      error: "permission_denied",
    });
    expect(refused.sources[0].stopped).toBe(true);

    const insecure = createLiveCaptioner({
      asrUrl: null,
      transport: new FakeService(),
      wakeLock: false,
      createSource: () => {
        throw new LiveError("insecure_context");
      },
    });
    await insecure.start();
    expect(insecure.getSnapshot()).toMatchObject({ state: "error", error: "insecure_context" });

    const noService = createLiveCaptioner({ asrUrl: null, wakeLock: false });
    await noService.start();
    expect(noService.getSnapshot()).toMatchObject({ state: "error", error: "no_service" });
  });

  it("lists a phrase whose words were given up", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1 },
        { kind: "room", seconds: 1 },
      ]),
    );
    live.service.transcribeCalls[0].resolve({ ok: false, code: "unsupported_audio" });
    await elapse(0);
    const { missed, lines, pieces } = live.captioner.getSnapshot();
    expect(lines).toEqual([]);
    expect(missed).toHaveLength(1);
    expect(missed[0].reason).toBe("unsupported_audio");
    expect(pieces[0].delayMs).toBeNull();
  });

  it("finishes when a clip has played to its end", async () => {
    const live = setup();
    await live.captioner.start({ kind: "clip", audio: new Blob([]), playAloud: false });
    live.service.healthy();
    await elapse(0);
    expect(live.source().kind).toBe("clip");
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 1.2 },
      ]),
    );
    live.source().emit({ type: "ended" });
    await elapse(0);
    expect(live.captioner.getSnapshot().state).toBe("stopping");
    answer(live.service.transcribeCalls[0], "نهاية المقطع");
    await elapse(0);
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "stopped", endedBy: "clip_end" });
    expect(live.lines.map((line) => line.text)).toEqual(["نهاية المقطع"]);
  });

  it("brings 48 kHz audio down to 16 kHz with the right times", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build(
        [
          { kind: "room", seconds: 1 },
          { kind: "speech", seconds: 2 },
          { kind: "room", seconds: 1 },
        ],
        48_000,
      ),
      48_000,
    );
    const [phrase] = live.captioner.getSnapshot().pending;
    expect(phrase.start).toBeGreaterThan(0.6);
    expect(phrase.start).toBeLessThan(1);
    expect(phrase.end).toBeGreaterThan(3);
    expect(phrase.end).toBeLessThan(3.5);
    const wav = decodeWav(Buffer.from(await live.service.transcribeCalls[0].audio.arrayBuffer()));
    expect(wav.sampleRate).toBe(16_000);
    expect(live.captioner.getElapsed()).toBeCloseTo(4, 2);
  });

  it("can start again after stopping, and a fresh engine stays idle when disposed", async () => {
    const live = setup();
    live.captioner.dispose();
    expect(live.captioner.getSnapshot().state).toBe("idle");
    await startReady(live);
    await live.captioner.stop();
    expect(live.captioner.getSnapshot().state).toBe("stopped");
    await live.captioner.start();
    expect(live.captioner.getSnapshot().state).toBe("listening");
    expect(live.captioner.getSnapshot().lines).toEqual([]);
    live.captioner.dispose();
    expect(live.captioner.getSnapshot().state).toBe("stopped");
    expect(live.source().stopped).toBe(true);
  });
});
