import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activityOf,
  createLiveCaptioner,
  type LiveActivity,
  type LiveLine,
  type LiveOptions,
  type LoudnessFrame,
} from "@/lib/live/captioner";
import {
  LiveError,
  type AudioSource,
  type SourceEvent,
  type SourceListener,
} from "@/lib/live/sources/types";
import { QUIET_STOP_SECONDS, SESSION_LIMIT_SECONDS } from "@/lib/live/tuning";
import { decodeWav } from "../../e2e/wav";
import { build } from "./audio";
import { answer, FakeService } from "./fakeService";

let clock = 0;
// The rules of every piece after the first, which a long phrase is cut by
// at 12 s (the first piece of a session is cut sooner, see tuning.ts).
const LATER_RULES = { firstShrinkFrom: 3, firstShrinkUntil: 8, firstMaxPiece: 12 };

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

// Plays audio into the source in chunks (20 ms unless asked), moving the
// clock and the timers on with it, as a microphone would.
async function play(
  source: FakeSource,
  audio: Float32Array,
  sampleRate = 16_000,
  chunkSeconds = 0.02,
) {
  const size = Math.round(sampleRate * chunkSeconds);
  for (let i = 0; i < audio.length; i += size) {
    const ms = (1000 * Math.min(size, audio.length - i)) / sampleRate;
    clock += ms;
    source.emit({ type: "chunk", samples: audio.slice(i, i + size), sampleRate, at: clock });
    await vi.advanceTimersByTimeAsync(ms);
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
    // The phrase ends at 3.0 s. The first piece of a session is cut after a
    // shorter pause than later ones: 0.25 to 0.5 s (tuning.ts), about 0.3 s
    // at this length.
    expect(report.pauseWaitMs).toBeGreaterThanOrEqual(230);
    expect(report.pauseWaitMs).toBeLessThanOrEqual(500);
    expect(report.queueMs).toBe(0);
    expect(report.delayMs).toBeCloseTo(
      report.pauseWaitMs + (report.queueMs ?? 0) + (report.requestMs ?? 0),
      5,
    );
    expect(delay.count).toBe(1);
    expect(delay.medianMs).toBe(report.delayMs);
  });

  // Piece 0 of a long phrase cut without a pause, answered with two lines.
  // The last line ends 0.2 s before the piece does. Its start is placed so
  // that the point 2.3 s before the piece's end (the 2 s piece 1 also
  // heard, and a 0.3 s margin) falls halfway through its fourth word, as
  // estimated from the letters: ذهبنا إلى السوق weigh 16 of the 30.
  function longPhraseLines(length: number, last: string) {
    const fraction = (16 / 30 + 25 / 30) / 2;
    const end = length - 0.2;
    const start = (length - 2.3 - end * fraction) / (1 - fraction);
    return [
      { id: 0, start: 0.3, end: start - 0.1, text: "كان أبوي يقول" },
      { id: 1, start, end, text: last },
    ];
  }

  async function playLongPhrase(live: ReturnType<typeof setup>) {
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
    const [first, second] = live.captioner.getSnapshot().pending;
    // The pieces share 2 s of audio around the cut.
    expect(first.end - second.start).toBeCloseTo(2, 5);
    return first;
  }

  it("never drops the piece that goes on from a long cut, however little speech it holds", async () => {
    // With a 12 s minimum of speech, the 6 s or so left of the 14 s phrase
    // after the long cut would count as a knock. It is sent all the same,
    // because the line held back from piece 0 waits for its answer.
    const live = setup({ cutter: { ...LATER_RULES, minSpeech: 12 } });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    const result = await live.captioner.stop();
    expect(result.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك والرطب",
    ]);
    expect(result.lines.map((line) => line.piece)).toEqual([0, 0, 1]);
  });

  it("shows the first words of a session at once, even when their sentence runs on", async () => {
    // The first piece of a session is cut by 5 s. Its one line runs into the
    // audio the next piece hears too: the words before that show now, as
    // nothing else is on screen yet.
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 9 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(live.service.transcribeCalls).toHaveLength(2);
    const [first] = live.captioner.getSnapshot().pending;
    const length = first.end - first.start;
    expect(length).toBeLessThanOrEqual(5);
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 0.2, text: "كتبوا سمعنا ركضوا جلسوا دخلوا" },
    ]);
    await elapse(0);
    expect(live.lines.length).toBe(1);
    expect(live.lines[0].text).not.toBe("كتبوا سمعنا ركضوا جلسوا دخلوا");
    expect("كتبوا سمعنا ركضوا جلسوا دخلوا".startsWith(live.lines[0].text)).toBe(true);
  });

  it("shows a long phrase at once, apart from the words the next piece heard too", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    // Only the words that may lie in the shared audio wait for piece 1.
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول", "ذهبنا إلى السوق"]);
    expect(live.lines[1].end).toBeLessThanOrEqual(first.end - 2.3 + 1e-6);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    // The words heard twice appear once, and the waiting words open the
    // next line instead of standing alone.
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك والرطب",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 0, 1]);
    expect(live.lines[2].start).toBeCloseTo(live.lines[1].end, 5);
  });

  it("drops a word shown too early when the next piece heard it too", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السمك"),
    );
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول", "ذهبنا إلى السوق"]);
    // The estimate was off: piece 1 heard السوق as well.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "السوق واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك والرطب",
    ]);
  });

  it("keeps a short last line whole until the next piece comes", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 2.8, text: "كان أبوي يقول" },
      { id: 1, start: length - 1.4, end: length - 0.2, text: "ذهبنا إلى السوق" },
    ]);
    await elapse(0);
    // Every word of the last line may lie in the shared audio.
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "السوق واشترينا السمك" },
    ]);
    await elapse(0);
    // The held line ends no sentence, so it opens the next piece's line.
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق واشترينا السمك",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 1]);
  });

  it("shows a held line that ends a sentence as a line of its own", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 2.8, text: "كان أبوي يقول" },
      { id: 1, start: length - 2, end: length - 0.9, text: "ذهبنا إلى السوق." },
      { id: 2, start: length - 0.8, end: length - 0.2, text: "واشترينا" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 1, text: "السوق." },
      { id: 1, start: 1.1, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    // The sentence the held words end shows on its own; the words after it
    // open the next piece's first line.
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق.",
      "واشترينا السمك والرطب",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 0, 1]);
    // Its end is estimated from the letters of the held words.
    expect(live.lines[1].end).toBeLessThan(live.lines[2].start + 0.1);
  });

  it("matches held words against every line the shared audio fell into", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    // The model split the shared audio over two lines on each side of the cut.
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 4, text: "كان أبوي يقول" },
      { id: 1, start: length - 3.8, end: length - 1.3, text: "ذهبنا إلى السوق" },
      { id: 2, start: length - 1.2, end: length - 0.2, text: "واشترينا" },
    ]);
    await elapse(0);
    // Every word that may lie in the shared audio waits, over both lines,
    // and so does the start of their sentence, as little of it would show.
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.6, text: "السوق" },
      { id: 1, start: 0.7, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق واشترينا السمك والرطب",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 1]);
  });

  it("finds the held words in the next piece's second line when its first is a broken word", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 4.2, text: "كان أبوي يقول" },
      { id: 1, start: length - 4, end: length - 0.2, text: "ذهبنا إلى السوق واشترينا السمك" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    // Piece 1 starts inside a word, and the model gave that piece a line.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.4, text: "سوق" },
      { id: 1, start: 0.5, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق واشترينا السمك والرطب",
    ]);
  });

  it("holds every line that lies in the shared audio, not only the last", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 2.8, text: "كان أبوي يقول" },
      { id: 1, start: length - 1.4, end: length - 0.9, text: "ذهبنا للسوق" },
      { id: 2, start: length - 0.8, end: length - 0.2, text: "واشترينا السمك" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.5, text: "للسوق" },
      { id: 1, start: 0.6, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا للسوق واشترينا السمك والرطب",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 1]);
  });

  it("shows the held words as the piece before's own when the next piece heard nothing new", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السمك"),
    );
    await elapse(0);
    answer(live.service.transcribeCalls[1], [{ id: 0, start: 0, end: 0.8, text: "السمك" }]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك",
    ]);
    expect(live.lines.map((line) => line.piece)).toEqual([0, 0, 0]);
    expect(live.captioner.getSnapshot().pieces[1].delayMs).toBeNull();
  });

  it("keeps words said again after the shared audio", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السمك"),
    );
    await elapse(0);
    // The line at 2.8 s starts after the shared audio: its words are new.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.5, text: "السمك" },
      { id: 1, start: 2.8, end: 3.3, text: "واشترينا السمك" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك واشترينا السمك",
    ]);
  });

  it("holds words that end just before the shared audio too, as their times are estimates", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    // Ten words of five letters, 0.6 s each, in a sentence that has run
    // long enough to show in part: the seventh ends 2.1 s before the end,
    // 0.1 s before the shared audio.
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 6.5, text: "كان أبوي يقول" },
      {
        id: 1,
        start: length - 6.3,
        end: length - 0.3,
        text: "كتبوا سمعنا ركضوا جلسوا دخلوا خرجوا لعبوا ضحكوا ناموا شربوا",
      },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "كتبوا سمعنا ركضوا جلسوا دخلوا خرجوا",
    ]);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "لعبوا ضحكوا ناموا شربوا وصلنا" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "كتبوا سمعنا ركضوا جلسوا دخلوا خرجوا",
      "لعبوا ضحكوا ناموا شربوا وصلنا",
    ]);
  });

  it("holds the last words even when their times say they ended before the shared audio", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 2.5, text: "كان أبوي يقول ذهبنا للسوق" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    // Piece 1 heard للسوق too.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "للسوق واشترينا السمك" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا للسوق واشترينا السمك",
    ]);
  });

  it("matches a next line that starts just after the shared audio, as line times are estimates", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السمك"),
    );
    await elapse(0);
    // The shared audio ends 1.2 s into piece 1; its second line starts at 1.3 s.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.4, text: "سوق" },
      { id: 1, start: 1.3, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السمك والرطب",
    ]);
  });

  it("splits the shared audio at the cut by time when no word agrees", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    // The last line lies in the shared audio and waits whole. By its
    // letters, its first two words lie before the cut (1 s into the
    // shared audio) and the last two after it.
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: length - 3, text: "كان أبوي يقول" },
      { id: 1, start: length - 2.2, end: length - 0.1, text: "ذهبنا للسوق واشترينا سمكة" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول"]);
    // Piece 1 heard the same words, all in other forms, so none agrees. Its
    // first line lies before the cut and its second after it.
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 0.8, text: "سوق" },
      { id: 1, start: 0.9, end: 3.4, text: "اشتري سمك طازة من البحر" },
    ]);
    await elapse(0);
    // Each word shows once, from the piece that heard it on its side.
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا للسوق اشتري سمك طازة من البحر",
    ]);
  });

  it("measures held words against the piece they came from", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    // Every word of piece 0 lies in the audio piece 1 heard too.
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: length - 1.4, end: length - 0.2, text: "ذهبنا إلى السوق" },
    ]);
    await elapse(0);
    expect(live.lines).toEqual([]);
    expect(live.captioner.getSnapshot().pieces[0].delayMs).toBeNull();
    await elapse(800);
    answer(live.service.transcribeCalls[1], [
      { id: 0, start: 0, end: 2.5, text: "السوق واشترينا السمك" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["ذهبنا إلى السوق واشترينا السمك"]);
    const [held, next] = live.captioner.getSnapshot().pieces;
    // Piece 0 ends inside the speech, at its cut; piece 1's speech ends at
    // 14.5 s. Both show at the same moment, so piece 0 waited that much more.
    expect(held.delayMs).not.toBeNull();
    expect(next.delayMs).not.toBeNull();
    const longer = (held.delayMs as number) - (next.delayMs as number);
    expect(Math.abs(longer - (14.5 - first.end) * 1000)).toBeLessThanOrEqual(40);
    expect(live.captioner.getSnapshot().delay.count).toBe(2);
  });

  it("marks a held piece as waited when the answer that shows its words waited", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    // The model falls asleep before piece 1 is answered.
    live.service.transcribeCalls[1].resolve({ ok: false, code: "timeout" });
    await elapse(0);
    expect(live.captioner.getSnapshot().service).toBe("waking");
    live.service.healthy();
    await elapse(0);
    answer(live.service.transcribeCalls[2], [
      { id: 0, start: 0, end: 2.5, text: "واشترينا السمك والرطب" },
    ]);
    await elapse(0);
    const [held, next] = live.captioner.getSnapshot().pieces;
    expect(next.waited).toBe(true);
    expect(held.waited).toBe(true);
    // Neither says anything about the normal delay.
    expect(live.captioner.getSnapshot().delay).toMatchObject({ count: 0, waited: 2 });
  });

  it("gives no delay to a piece whose answer shows only the words held from the one before", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    const length = first.end - first.start;
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(length, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    const early = live.captioner.getSnapshot().pieces[0].delayMs as number;
    await elapse(800);
    // Piece 1 heard nothing new: only the held words of piece 0 show now.
    answer(live.service.transcribeCalls[1], []);
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السم",
    ]);
    const [held, next] = live.captioner.getSnapshot().pieces;
    expect(next.delayMs).toBeNull();
    // Piece 0 is complete only now, 800 ms after its first lines.
    expect(held.delayMs).toBeCloseTo(early + 800, 5);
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

  it("keeps only the first keepSeconds of audio and goes on listening", async () => {
    const live = setup({ keepAudio: true, keepSeconds: 2 });
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 4 }]));
    await elapse(0);
    expect(live.captioner.getSnapshot().state).toBe("listening");
    const recording = live.captioner.getRecording();
    expect(recording).not.toBeNull();
    const wav = decodeWav(Buffer.from(await (recording as Blob).arrayBuffer()));
    expect(wav.samples.length).toBe(2 * 16_000);
    // A new session starts its kept audio again from its own start.
    await live.captioner.stop();
    await live.captioner.start();
    await elapse(0);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    const again = decodeWav(Buffer.from(await (live.captioner.getRecording() as Blob).arrayBuffer()));
    expect(again.samples.length).toBe(16_000);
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

  it("keeps asking for a tap while an ended microphone still sends zeros", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    const heard = live.captioner.getElapsed();
    live.source().emit({ type: "interrupted", final: true });
    // The context runs on, so the ended track still sends buffers of zeros.
    await play(live.source(), new Float32Array(16_000 * 4));
    expect(live.captioner.getSnapshot()).toMatchObject({
      state: "interrupted",
      needsTap: true,
      noSignal: false,
    });
    // Not even a running context brings an ended track back.
    live.source().emit({ type: "resumed" });
    await play(live.source(), new Float32Array(16_000 * 0.5));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "interrupted", needsTap: true });
    expect(live.captioner.getElapsed()).toBe(heard);

    await live.captioner.resume();
    expect(live.sources).toHaveLength(2);
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "listening", needsTap: false });
    await play(live.source(), build([{ kind: "room", seconds: 0.5 }]));
    expect(live.captioner.getSnapshot().state).toBe("listening");
  });

  it("stays paused while a muted microphone sends zeros, and goes on when sound comes back", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    const heard = live.captioner.getElapsed();
    live.source().emit({ type: "interrupted", final: false });
    await play(live.source(), new Float32Array(16_000 * 1));
    expect(live.captioner.getSnapshot()).toMatchObject({
      state: "interrupted",
      needsTap: false,
      noSignal: false,
    });
    // The zeros are not part of the session.
    expect(live.captioner.getElapsed()).toBe(heard);
    // Still muted after the wait: a tap is offered.
    await play(live.source(), new Float32Array(16_000 * 1.5));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "interrupted", needsTap: true });
    // The room is heard again without a tap: listening goes on by itself.
    await play(live.source(), build([{ kind: "room", seconds: 0.5 }]));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "listening", needsTap: false });
    expect(live.sources).toHaveLength(1);
  });

  it("does not take sound already on its way for the microphone coming back", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    live.source().emit({ type: "interrupted", final: false });
    // Buffers heard before the mute still arrive for a moment, then zeros.
    await play(live.source(), build([{ kind: "room", seconds: 0.1 }]));
    await play(live.source(), new Float32Array(16_000 * 1));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "interrupted", needsTap: false });
    await play(live.source(), new Float32Array(16_000 * 1.2));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "interrupted", needsTap: true });
  });

  it("takes zeros as audio again once the source says it flows", async () => {
    // A clip can hold exact zeros, and an unmuted microphone may start with
    // a few: after the source's word, they count.
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 1 }]));
    live.source().emit({ type: "interrupted", final: false });
    await play(live.source(), new Float32Array(16_000 * 0.2));
    expect(live.captioner.getSnapshot().state).toBe("interrupted");
    live.source().emit({ type: "resumed" });
    await play(live.source(), new Float32Array(16_000 * 0.2));
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "listening", needsTap: false });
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
  it("wakes the model before a session, and says so", async () => {
    const live = setup();
    const { captioner, service } = live;
    expect(captioner.getSnapshot().activity).toBe("off");
    captioner.warmUp();
    captioner.warmUp();
    expect(service.healthCalls).toHaveLength(1);
    expect(captioner.getSnapshot().service).toBe("waking");
    expect(captioner.getSnapshot().activity).toBe("waking");
    expect(captioner.getSnapshot().serviceSince).toBe(clock);
    // A health call that ran out of time means the model still wakes.
    service.healthFails("timeout");
    await elapse(0);
    expect(service.healthCalls).toHaveLength(2);
    expect(captioner.getSnapshot().activity).toBe("waking");
    await elapse(5_000);
    service.healthy("woken-model");
    await elapse(0);
    expect(captioner.getSnapshot().service).toBe("ready");
    expect(captioner.getSnapshot().activity).toBe("ready");
    expect(captioner.getSnapshot().modelId).toBe("woken-model");
    expect(captioner.getSnapshot().serviceSince).toBe(clock);
    // Nothing keeps the model awake, so after a long rest it may sleep.
    await elapse(5 * 60_000);
    expect(service.healthCalls).toHaveLength(2);
    expect(captioner.getSnapshot().service).toBe("idle");
    expect(captioner.getSnapshot().activity).toBe("off");
  });

  it("hands a wake in progress over to the session", async () => {
    const live = setup();
    const { captioner, service } = live;
    captioner.warmUp();
    const warming = service.healthCalls[0];
    await captioner.start();
    expect(warming.signal.aborted).toBe(true);
    expect(service.healthCalls).toHaveLength(2);
    // A session asks on its own; warmUp waits for it to end.
    captioner.warmUp();
    expect(service.healthCalls).toHaveLength(2);
    expect(captioner.getSnapshot().activity).toBe("waking");
    service.healthy();
    await elapse(0);
    expect(captioner.getSnapshot().activity).toBe("listening");
  });

  it("tells the logo what is happening, one word at a time", async () => {
    const live = setup();
    const { captioner, service } = live;
    const seen: LiveActivity[] = [];
    captioner.subscribe(() => {
      const activity = captioner.getSnapshot().activity;
      if (seen.at(-1) !== activity) seen.push(activity);
    });
    const starting = captioner.start();
    expect(captioner.getSnapshot().activity).toBe("starting");
    await starting;
    service.healthy();
    await elapse(0);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(captioner.getSnapshot().activity).toBe("captioning");
    answer(service.transcribeCalls[0], "مرحبا");
    await elapse(0);
    expect(captioner.getSnapshot().activity).toBe("listening");
    live.source().emit({ type: "interrupted", final: true });
    expect(captioner.getSnapshot().activity).toBe("paused");
    await captioner.resume();
    await play(live.source(), build([{ kind: "room", seconds: 0.2 }]));
    expect(captioner.getSnapshot().activity).toBe("listening");
    await captioner.stop();
    expect(seen).toEqual([
      "starting",
      "waking",
      "listening",
      "hearing",
      "captioning",
      "listening",
      "paused",
      "starting",
      "listening",
      "finishing",
      "ready",
    ]);
  });

  it("says when the speech service cannot be reached, unless someone is speaking", () => {
    const base = { state: "listening" as const, pending: [], phrase: null };
    expect(activityOf({ ...base, service: "offline" })).toBe("no_connection");
    expect(activityOf({ ...base, service: "unreachable" })).toBe("no_connection");
    expect(activityOf({ ...base, service: "unavailable" })).toBe("no_connection");
    expect(activityOf({ ...base, service: "offline", phrase: { start: 1 } })).toBe("hearing");
    expect(activityOf({ ...base, service: "waking", phrase: { start: 1 } })).toBe("hearing");
    expect(
      activityOf({
        ...base,
        service: "ready",
        pending: [{ piece: 0, start: 0, end: 1, status: "sending" }],
      }),
    ).toBe("captioning");
    expect(activityOf({ ...base, state: "stopped", service: "waking" })).toBe("waking");
    expect(activityOf({ ...base, state: "idle", service: "unreachable" })).toBe("no_connection");
    expect(activityOf({ ...base, state: "error", service: "ready" })).toBe("error");
  });

  it("shows no connection between phrases, and forgets it once the session ends", async () => {
    const live = setup();
    const { captioner, service } = live;
    await captioner.start();
    service.healthFails("network");
    await elapse(0);
    expect(captioner.getSnapshot().service).toBe("unreachable");
    expect(captioner.getSnapshot().activity).toBe("no_connection");
    await captioner.stop();
    expect(captioner.getSnapshot().service).toBe("idle");
    expect(captioner.getSnapshot().activity).toBe("off");
  });

  it("feeds the voice meter and the glow every 20 ms, and lets them rest on stop", async () => {
    const live = setup();
    await startReady(live);
    const frames: LoudnessFrame[] = [];
    const stopWatching = live.captioner.onLoudness((frame) => frames.push(frame));
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 0.5 },
      ]),
    );
    // About 50 frames a second.
    expect(frames.length).toBeGreaterThanOrEqual(70);
    expect(frames.length).toBeLessThanOrEqual(76);
    const room = frames.slice(30, 45);
    const voice = frames.slice(-15);
    expect(Math.max(...room.map((frame) => frame.level))).toBeLessThan(0.05);
    expect(Math.min(...voice.map((frame) => frame.level))).toBeGreaterThan(0.2);
    // The glow follows more slowly than the meter.
    const firstLoud = frames.findIndex((frame, i) => i > 45 && frame.level > 0.2);
    expect(frames[firstLoud].glow).toBeLessThan(frames[firstLoud].level);
    expect(frames.at(-1)?.glow ?? 0).toBeGreaterThan(0.1);
    for (const frame of frames) {
      expect(frame.rms).toBeCloseTo(10 ** (frame.db / 20), 9);
    }
    expect(voice.some((frame) => frame.speaking)).toBe(true);
    expect(room.every((frame) => !frame.speaking)).toBe(true);
    expect(live.captioner.getLoudness()).toBe(frames.at(-1));
    expect(live.captioner.getLevel()).toBe(frames.at(-1)?.level);

    const done = live.captioner.stop();
    await elapse(0);
    const last = frames.at(-1);
    expect(last).toMatchObject({ level: 0, glow: 0, rms: 0, speaking: false });
    expect(live.captioner.getLevel()).toBe(0);
    stopWatching();
    answer(live.service.transcribeCalls[0], "مرحبا");
    await done;
  });

  it("stamps the lines of one piece with the moment they arrived", async () => {
    const live = setup();
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 1 },
      ]),
    );
    await elapse(800);
    const arrival = clock;
    answer(live.service.transcribeCalls[0], [
      { id: 0, start: 0.3, end: 1.4, text: "السلام عليكم" },
      { id: 1, start: 1.5, end: 2.3, text: "شحالكم" },
    ]);
    await elapse(0);
    expect(live.lines.map((line) => line.arrivedAt)).toEqual([arrival, arrival]);
  });
  it("shows the waiting words of a long phrase when the next piece fails", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(first.end - first.start, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    expect(live.lines.map((line) => line.text)).toEqual(["كان أبوي يقول", "ذهبنا إلى السوق"]);
    // The next piece fails three times with a server error and is given up.
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(live.service.transcribeCalls).toHaveLength(1 + attempt);
      live.service.transcribeCalls[attempt].resolve({ ok: false, code: "internal_error" });
      await elapse(1_000);
    }
    expect(live.service.transcribeCalls).toHaveLength(4);
    expect(live.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السم",
    ]);
    expect(live.captioner.getSnapshot().missed).toMatchObject([
      { piece: 1, reason: "internal_error" },
    ]);
  });

  it("shows the waiting words on stop when the next piece never answers", async () => {
    const live = setup({ cutter: LATER_RULES });
    const first = await playLongPhrase(live);
    answer(
      live.service.transcribeCalls[0],
      longPhraseLines(first.end - first.start, "ذهبنا إلى السوق واشترينا السم"),
    );
    await elapse(0);
    const done = live.captioner.stop();
    // Stop waits three minutes for a model that may still be waking.
    await elapse(180_000);
    const result = await done;
    expect(result.lines.map((line) => line.text)).toEqual([
      "كان أبوي يقول",
      "ذهبنا إلى السوق",
      "واشترينا السم",
    ]);
    expect(live.captioner.getSnapshot().missed).toMatchObject([{ piece: 1, reason: "stopped" }]);
  });

  it("stops by itself after a quiet spell, and starts again with a tap", async () => {
    const live = setup({ quietStopSeconds: 3 });
    await startReady(live);
    await play(
      live.source(),
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 3 },
      ]),
    );
    // The phrase closed half a second after the speech, 3 s ago at most.
    expect(live.captioner.getSnapshot().state).toBe("listening");
    answer(live.service.transcribeCalls[0], "مرحبا");
    await play(live.source(), build([{ kind: "room", seconds: 0.6 }]));
    await elapse(0);
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "stopped", endedBy: "no_speech" });
    expect(live.captioner.getSnapshot().lines.map((line) => line.text)).toEqual(["مرحبا"]);
    expect(live.source().stopped).toBe(true);
    await live.captioner.start();
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "listening", endedBy: null });
    // The new session counts its quiet from its own start, not from the
    // last speech of the session before.
    await play(live.source(), build([{ kind: "room", seconds: 2.5 }]));
    expect(live.captioner.getSnapshot().state).toBe("listening");
    await play(live.source(), build([{ kind: "room", seconds: 0.6 }]));
    await elapse(0);
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "stopped", endedBy: "no_speech" });
  });

  it("stops after two quiet minutes and after half an hour unless a screen asks otherwise", async () => {
    expect(QUIET_STOP_SECONDS).toBe(120);
    expect(SESSION_LIMIT_SECONDS).toBe(30 * 60);
    const live = setup();
    await startReady(live);
    await play(live.source(), build([{ kind: "room", seconds: 119 }]), 16_000, 0.1);
    expect(live.captioner.getSnapshot().state).toBe("listening");
    await play(live.source(), build([{ kind: "room", seconds: 1.2 }]), 16_000, 0.1);
    await elapse(0);
    expect(live.captioner.getSnapshot()).toMatchObject({ state: "stopped", endedBy: "no_speech" });

    const limited = setup({ maxSeconds: 4, quietStopSeconds: null });
    await startReady(limited);
    await play(limited.source(), build([{ kind: "room", seconds: 5 }]), 16_000, 0.1);
    await elapse(0);
    expect(limited.captioner.getSnapshot()).toMatchObject({
      state: "stopped",
      endedBy: "max_length",
    });

    const endless = setup({ maxSeconds: null, quietStopSeconds: null });
    await startReady(endless);
    await play(endless.source(), build([{ kind: "room", seconds: 125 }]), 16_000, 0.1);
    expect(endless.captioner.getSnapshot().state).toBe("listening");
    endless.captioner.cancel();

    // 0 turns a limit off too.
    const zero = setup({ maxSeconds: 0, quietStopSeconds: 0 });
    await startReady(zero);
    await play(zero.source(), build([{ kind: "room", seconds: 125 }]), 16_000, 0.1);
    expect(zero.captioner.getSnapshot().state).toBe("listening");
    zero.captioner.cancel();
  });

  it("says so when the microphone sends nothing but zeros", async () => {
    const live = setup();
    await startReady(live);
    await play(live.source(), new Float32Array(16_000 * 3.2));
    expect(live.captioner.getSnapshot().noSignal).toBe(true);
    await play(live.source(), build([{ kind: "room", seconds: 0.2 }]));
    expect(live.captioner.getSnapshot().noSignal).toBe(false);
  });
});
