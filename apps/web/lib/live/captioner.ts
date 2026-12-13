// The live caption engine: microphone (or a clip) in, timed Arabic caption
// lines out, one phrase at a time. See README.md in this folder for how to
// use it from a screen.
//
// Pipeline: source (Web Audio) -> Resampler (to 16 kHz) -> PhraseCutter
// (cuts at pauses) -> 16 kHz mono WAV -> PieceSender (POST /transcribe,
// in order, with retries) -> lines with times from the start of listening.

import { PhraseCutter, type CutReason, type Piece } from "@/lib/live/cutter";
import { LevelMeter } from "@/lib/live/level";
import { mergeShared } from "@/lib/live/merge";
import { EMPTY_SUMMARY, summarise, type DelaySummary, type PieceReport } from "@/lib/live/metrics";
import { Resampler } from "@/lib/live/resample";
import { PieceSender, type JobResult, type ServiceStatus } from "@/lib/live/sender";
import { httpTransport, type SpeechTransport } from "@/lib/live/service";
import { createClipSource } from "@/lib/live/sources/clip";
import { createMicrophoneSource } from "@/lib/live/sources/microphone";
import {
  LiveError,
  type AudioSource,
  type LiveErrorCode,
  type SourceEvent,
  type SourceRequest,
} from "@/lib/live/sources/types";
import {
  AUTO_RESUME_MS,
  DEFAULT_SENDER_SETTINGS,
  DIGITAL_SILENCE_MS,
  MAX_KEPT_AUDIO_SECONDS,
  SAMPLE_RATE,
  STALL_MS,
  STOP_DEADLINE_MS,
  type CutterSettings,
  type SenderSettings,
} from "@/lib/live/tuning";
import { ScreenWakeLock, type WakeLockState } from "@/lib/live/wakeLock";
import { toInt16, wavBlob } from "@/lib/live/wav";

export type LiveState =
  | "idle"
  // Asking for the microphone, or loading the clip.
  | "starting"
  | "listening"
  // The system stopped the audio (screen locked, a call, another app).
  // `needsTap` says whether only a tap on resume() can start it again.
  | "interrupted"
  // Audio has stopped; the last captions are on their way.
  | "stopping"
  | "stopped"
  | "error";

export type LiveLine = {
  // Counts from 0 in the session.
  id: number;
  // The piece it came from.
  piece: number;
  // Seconds of audio from the start of listening. Time while the audio was
  // interrupted is not counted, so these match a recording of the session.
  start: number;
  end: number;
  // Arabic exactly as the model wrote it, apart from words heard twice at a
  // cut without a pause (see merge.ts).
  text: string;
};

export type PendingPhrase = {
  piece: number;
  start: number;
  end: number;
  status: "waiting" | "sending" | "retrying";
};

export type MissedPhrase = {
  piece: number;
  start: number;
  end: number;
  reason: string;
};

export type LiveSnapshot = {
  state: LiveState;
  error: LiveErrorCode | null;
  source: SourceRequest["kind"] | null;
  // The speech service: waking, ready, offline, unreachable, unavailable.
  service: ServiceStatus;
  modelId: string | null;
  // The phrase being spoken now: someone talks and it has not been cut yet.
  phrase: { start: number } | null;
  // Phrases cut and waiting for their captions, oldest first.
  pending: readonly PendingPhrase[];
  // Final lines, in order. A line never changes once it is here.
  lines: readonly LiveLine[];
  // Phrases whose words were given up.
  missed: readonly MissedPhrase[];
  // The last pieces, for the delay readout.
  pieces: readonly PieceReport[];
  delay: DelaySummary;
  wakeLock: WakeLockState;
  // Audio arrives but is exactly zero: the system muted the microphone.
  noSignal: boolean;
  needsTap: boolean;
  endedBy: "stop" | "clip_end" | "max_length" | null;
  // Which kind of audio node runs: "worklet" or "script" (older browsers).
  // Null until audio flows. Shown on the check page.
  captureKind: string | null;
};

export type LiveResult = {
  lines: LiveLine[];
  // Seconds of audio heard.
  seconds: number;
  // The session as a 16 kHz mono WAV, when `keepAudio` was asked for.
  audio: Blob | null;
};

export type LiveOptions = {
  // Base URL of the speech service (NEXT_PUBLIC_ASR_URL).
  asrUrl: string | null;
  // Replaces the HTTP calls, for tests and saved captions.
  transport?: SpeechTransport;
  // Keep the session audio for getRecording() (for example a Voice card).
  keepAudio?: boolean;
  // Stop by itself after this many seconds of audio.
  maxSeconds?: number | null;
  // Keep the screen on while listening. On by default.
  wakeLock?: boolean;
  cutter?: Partial<CutterSettings>;
  sender?: Partial<SenderSettings>;
  // Makes the audio source. Tests pass a fake.
  createSource?: (request: SourceRequest) => AudioSource;
  now?: () => number;
};

const MAX_REPORTS = 200;
const WATCHDOG_MS = 500;

type PieceInfo = {
  start: number;
  end: number;
  reason: CutReason;
  sharedBefore: number;
  sharedAfter: number;
  speechEndAt: number;
  cutAt: number;
};

type HeldLine = Omit<LiveLine, "id">;

const INITIAL: LiveSnapshot = {
  state: "idle",
  error: null,
  source: null,
  service: "idle",
  modelId: null,
  phrase: null,
  pending: [],
  lines: [],
  missed: [],
  pieces: [],
  delay: EMPTY_SUMMARY,
  wakeLock: "off",
  noSignal: false,
  needsTap: false,
  endedBy: null,
  captureKind: null,
};

function defaultSource(request: SourceRequest): AudioSource {
  return request.kind === "clip"
    ? createClipSource(request.audio, { playAloud: request.playAloud })
    : createMicrophoneSource(request.options);
}

export class LiveCaptioner {
  private readonly options: LiveOptions;
  private readonly now: () => number;
  private readonly transport: SpeechTransport | null;
  private readonly makeSource: (request: SourceRequest) => AudioSource;
  private readonly meter = new LevelMeter();
  private readonly wakeLock: ScreenWakeLock;
  private readonly listeners = new Set<() => void>();
  private readonly lineListeners = new Set<(line: LiveLine) => void>();
  private snapshot: LiveSnapshot = INITIAL;

  private generation = 0;
  private request: SourceRequest | null = null;
  private source: AudioSource | null = null;
  private sender: PieceSender | null = null;
  private cutter: PhraseCutter;
  private resampler: Resampler | null = null;
  private anchors: { sample: number; at: number }[] = [];
  private infos = new Map<number, PieceInfo>();
  private held: HeldLine | null = null;
  private reports: PieceReport[] = [];
  private nextLineId = 0;
  private lastChunkAt = 0;
  private zeroSince: number | null = null;
  private recording: Int16Array[] = [];
  private recordedSamples = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping: Promise<LiveResult> | null = null;
  private listeningToPage = false;

  constructor(options: LiveOptions) {
    this.options = options;
    this.now = options.now ?? (() => performance.now());
    const requestTimeoutMs =
      options.sender?.requestTimeoutMs ?? DEFAULT_SENDER_SETTINGS.requestTimeoutMs;
    this.transport =
      options.transport ??
      (options.asrUrl ? httpTransport(options.asrUrl, requestTimeoutMs) : null);
    this.makeSource = options.createSource ?? defaultSource;
    this.wakeLock = new ScreenWakeLock((state) => this.update({ wakeLock: state }));
    this.cutter = this.newCutter();
  }

  // For useSyncExternalStore: subscribe(listener) returns an unsubscribe.
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): LiveSnapshot => this.snapshot;

  // Calls `listener` once for every new final line, in order. For a Majlis
  // host this is where a line goes to the room.
  onLine(listener: (line: LiveLine) => void): () => void {
    this.lineListeners.add(listener);
    return () => this.lineListeners.delete(listener);
  }

  // How loud the voice is right now, from 0 (the room) to 1, for the voice
  // meter and the gradient. Cheap: read it in requestAnimationFrame.
  getLevel(): number {
    return this.snapshot.state === "listening" ? this.meter.level : 0;
  }

  // The same in dB against full scale, and the room level.
  getLevelDb(): { level: number; room: number } {
    return { level: this.meter.levelDb, room: this.cutter.noiseFloorDb };
  }

  // Seconds of audio heard in this session.
  getElapsed(): number {
    return this.cutter.samplesSeen / SAMPLE_RATE;
  }

  // The session audio as a 16 kHz mono WAV, when `keepAudio` was set.
  getRecording(): Blob | null {
    if (!this.options.keepAudio) return null;
    const all = new Int16Array(this.recordedSamples);
    let offset = 0;
    for (const chunk of this.recording) {
      all.set(chunk, offset);
      offset += chunk.length;
    }
    return wavBlob(all, SAMPLE_RATE);
  }

  // Starts a new session. Call it straight from a tap handler: the audio
  // context is made before the first await, as iPhone Safari requires.
  start(request: SourceRequest = { kind: "microphone" }): Promise<void> {
    const state = this.snapshot.state;
    if (state === "starting" || state === "listening" || state === "interrupted" || state === "stopping") {
      return Promise.resolve();
    }
    this.reset();
    this.request = request;
    if (this.transport === null) {
      this.update({ ...INITIAL, state: "error", error: "no_service", source: request.kind });
      return Promise.resolve();
    }
    let source: AudioSource;
    try {
      source = this.makeSource(request);
    } catch (error) {
      this.update({
        ...INITIAL,
        state: "error",
        error: error instanceof LiveError ? error.code : "audio_failed",
        source: request.kind,
      });
      return Promise.resolve();
    }
    this.source = source;
    this.sender = this.newSender(this.transport);
    this.update({ ...INITIAL, state: "starting", source: request.kind });
    // Wake the model now; it can take a while.
    this.sender.warmUp();
    if (this.options.wakeLock !== false) this.wakeLock.enable();
    this.watchPage(true);
    return this.attach(source);
  }

  // Stops listening and waits for the last captions.
  stop(): Promise<LiveResult> {
    return this.finish("stop");
  }

  // After an interruption that needs a tap. Call it straight from the tap.
  resume(): Promise<void> {
    if (this.snapshot.state !== "interrupted" || this.request === null) return Promise.resolve();
    if (this.request.kind === "clip") {
      const source = this.source;
      this.update({ needsTap: false });
      return source ? source.resume().then(() => this.armResumeCheck()) : Promise.resolve();
    }
    // The microphone starts over with a new context, made inside the tap.
    this.source?.stop();
    let source: AudioSource;
    try {
      source = this.makeSource(this.request);
    } catch (error) {
      this.fail(error instanceof LiveError ? error.code : "audio_failed");
      return Promise.resolve();
    }
    this.source = source;
    this.update({ state: "starting", needsTap: false });
    return this.attach(source);
  }

  // Stops at once and drops captions still on their way.
  cancel(): void {
    this.teardown();
    this.held = null;
    const state = this.snapshot.state;
    if (state === "idle" || state === "stopped" || state === "error") return;
    this.update({ state: "stopped", pending: [], phrase: null, endedBy: "stop", needsTap: false });
  }

  // Releases the microphone, the screen lock and every timer. The engine
  // can start again afterwards (React runs effects twice in development).
  dispose(): void {
    this.cancel();
  }

  // ---- internals ----

  private update(patch: Partial<LiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private newCutter(): PhraseCutter {
    return new PhraseCutter(
      {
        piece: (piece) => this.onPiece(piece),
        frame: (frame) => this.meter.update(frame.db, frame.floorDb),
      },
      this.options.cutter,
    );
  }

  private newSender(transport: SpeechTransport): PieceSender {
    const generation = this.generation;
    return new PieceSender({
      transport,
      settings: this.options.sender,
      now: this.now,
      events: {
        result: (result) => {
          if (generation === this.generation) this.onResult(result);
        },
        status: (service, modelId) => {
          if (generation === this.generation) this.update({ service, modelId });
        },
        progress: (index, stage) => {
          if (generation !== this.generation) return;
          this.update({
            pending: this.snapshot.pending.map((phrase) =>
              phrase.piece === index ? { ...phrase, status: stage } : phrase,
            ),
          });
        },
      },
    });
  }

  private reset(): void {
    this.teardown();
    this.generation += 1;
    this.cutter = this.newCutter();
    this.resampler = null;
    this.anchors = [];
    this.infos = new Map();
    this.held = null;
    this.reports = [];
    this.nextLineId = 0;
    this.zeroSince = null;
    this.recording = [];
    this.recordedSamples = 0;
    this.stopping = null;
    this.meter.reset();
  }

  private teardown(): void {
    this.stopWatchdog();
    this.watchPage(false);
    this.wakeLock.disable();
    const source = this.source;
    this.source = null;
    source?.stop();
    this.sender?.close();
    this.meter.reset();
  }

  private fail(code: LiveErrorCode): void {
    this.teardown();
    this.update({ state: "error", error: code, phrase: null, needsTap: false });
  }

  private async attach(source: AudioSource): Promise<void> {
    const generation = this.generation;
    try {
      await source.start((event) => this.onSourceEvent(source, event));
    } catch (error) {
      if (this.source !== source || generation !== this.generation) return;
      this.fail(error instanceof LiveError ? error.code : "audio_failed");
      return;
    }
    if (this.source !== source || generation !== this.generation) {
      source.stop();
      return;
    }
    this.lastChunkAt = this.now();
    this.update({ state: "listening", needsTap: false, captureKind: source.captureKind });
    this.startWatchdog();
  }

  private onSourceEvent(source: AudioSource, event: SourceEvent): void {
    if (source !== this.source) return;
    switch (event.type) {
      case "chunk":
        this.onChunk(event.samples, event.sampleRate, event.at);
        break;
      case "interrupted":
        this.interrupt(event.final);
        break;
      case "resumed":
        // Audio will flow again; the next chunk brings the state back.
        break;
      case "ended":
        void this.finish("clip_end");
        break;
    }
  }

  private onChunk(samples: Float32Array, sampleRate: number, at: number): void {
    const state = this.snapshot.state;
    if (state !== "listening" && state !== "interrupted" && state !== "starting") return;
    if (state === "listening" && at - this.lastChunkAt > STALL_MS) {
      // Audio stopped and came back before the stall check saw it (timers
      // sleep in a hidden page). The phrase before the gap ends there.
      this.endStretch();
    }
    this.lastChunkAt = at;
    if (state === "interrupted") {
      this.clearResumeTimer();
      this.update({ state: "listening", needsTap: false });
    }
    this.checkSignal(samples, at);
    if (this.resampler === null || this.resampler.inputRate !== sampleRate) {
      this.closeResampler(at);
      this.resampler = new Resampler(sampleRate, SAMPLE_RATE);
    }
    this.feed(this.resampler.push(samples), at);
    const max = this.options.maxSeconds;
    if (max && this.getElapsed() >= max) void this.finish("max_length");
  }

  private checkSignal(samples: Float32Array, at: number): void {
    let silent = true;
    for (let i = 0; i < samples.length; i += 1) {
      if (samples[i] !== 0) {
        silent = false;
        break;
      }
    }
    if (!silent) {
      this.zeroSince = null;
      if (this.snapshot.noSignal) this.update({ noSignal: false });
      return;
    }
    this.zeroSince ??= at;
    if (!this.snapshot.noSignal && at - this.zeroSince >= DIGITAL_SILENCE_MS) {
      this.update({ noSignal: true });
    }
  }

  private feed(samples: Float32Array, at: number): void {
    if (samples.length === 0) return;
    this.anchors.push({ sample: this.cutter.samplesSeen + samples.length, at });
    if (this.anchors.length > 3000) this.anchors.splice(0, 1000);
    this.keep(samples);
    this.cutter.push(samples);
    this.syncPhrase();
  }

  private keep(samples: Float32Array): void {
    if (!this.options.keepAudio) return;
    const limit =
      Math.min(this.options.maxSeconds ?? MAX_KEPT_AUDIO_SECONDS, MAX_KEPT_AUDIO_SECONDS) *
      SAMPLE_RATE;
    const room = limit - this.recordedSamples;
    if (room <= 0) return;
    const part = samples.length > room ? samples.subarray(0, room) : samples;
    this.recording.push(toInt16(part));
    this.recordedSamples += part.length;
  }

  private syncPhrase(): void {
    const start = this.cutter.phraseStart;
    const current = this.snapshot.phrase;
    if (start === null) {
      if (current !== null) this.update({ phrase: null });
    } else if (current === null || current.start !== start / SAMPLE_RATE) {
      this.update({ phrase: { start: start / SAMPLE_RATE } });
    }
  }

  private closeResampler(at: number): void {
    if (this.resampler === null) return;
    this.feed(this.resampler.flush(), at);
    this.resampler = null;
  }

  // The time a session sample was heard, in performance.now() time.
  private wallTime(sample: number): number {
    const anchors = this.anchors;
    for (let i = anchors.length - 1; i >= 0; i -= 1) {
      if (i === 0 || anchors[i - 1].sample < sample) {
        const anchor = anchors[i];
        return anchor.at - ((anchor.sample - sample) / SAMPLE_RATE) * 1000;
      }
    }
    return this.now();
  }

  private onPiece(piece: Piece): void {
    const cutAt = this.now();
    const info: PieceInfo = {
      start: piece.start / SAMPLE_RATE,
      end: piece.end / SAMPLE_RATE,
      reason: piece.reason,
      sharedBefore: piece.sharedBefore,
      sharedAfter: piece.sharedAfter,
      speechEndAt: Math.min(cutAt, this.wallTime(piece.speechEnd)),
      cutAt,
    };
    this.infos.set(piece.index, info);
    this.update({
      pending: [
        ...this.snapshot.pending,
        { piece: piece.index, start: info.start, end: info.end, status: "waiting" },
      ],
    });
    this.sender?.add({
      index: piece.index,
      audio: wavBlob(piece.samples, SAMPLE_RATE),
      seconds: (piece.end - piece.start) / SAMPLE_RATE,
      queuedAt: cutAt,
    });
  }

  private onResult(result: JobResult): void {
    const index = result.job.index;
    const info = this.infos.get(index);
    this.infos.delete(index);
    const pending = this.snapshot.pending.filter((phrase) => phrase.piece !== index);
    if (!info) {
      this.update({ pending });
      return;
    }
    const shown: HeldLine[] = [];
    if (result.ok) {
      let lines: HeldLine[] = result.segments
        .map((segment) => ({
          piece: index,
          start: Math.min(info.end, Math.max(info.start, info.start + segment.start)),
          end: Math.min(info.end, Math.max(info.start, info.start + segment.end)),
          text: segment.text.trim(),
        }))
        .filter((line) => line.text !== "");
      if (this.held !== null) {
        const held = this.held;
        this.held = null;
        if (info.sharedBefore > 0 && lines.length > 0) {
          const merged = mergeShared({
            before: held.text,
            beforeSeconds: held.end - held.start,
            after: lines[0].text,
            afterSeconds: lines[0].end - lines[0].start,
            sharedSeconds: info.sharedBefore / 2 / SAMPLE_RATE,
          });
          held.text = merged.before;
          lines[0] = { ...lines[0], text: merged.after };
          lines = lines.filter((line) => line.text !== "");
        }
        if (held.text !== "") shown.push(held);
      }
      if (info.sharedAfter > 0 && lines.length > 0) {
        // Its last line waits for the next piece, which heard its end too.
        this.held = lines.pop() ?? null;
      }
      shown.push(...lines);
    } else {
      if (this.held !== null) {
        shown.push(this.held);
        this.held = null;
      }
    }
    const shownAt = this.now();
    const report: PieceReport = {
      piece: index,
      reason: info.reason,
      seconds: info.end - info.start,
      lines: shown.length,
      ok: result.ok,
      pauseWaitMs: Math.max(0, info.cutAt - info.speechEndAt),
      queueMs:
        result.timing.firstSentAt === null ? null : result.timing.firstSentAt - info.cutAt,
      requestMs:
        result.timing.sentAt === null || result.timing.answeredAt === null
          ? null
          : result.timing.answeredAt - result.timing.sentAt,
      delayMs: result.ok && shown.length > 0 ? shownAt - info.speechEndAt : null,
      attempts: result.timing.attempts,
      waited: result.timing.waited,
    };
    this.reports.push(report);
    if (this.reports.length > MAX_REPORTS) this.reports.shift();
    const missed = result.ok
      ? this.snapshot.missed
      : [
          ...this.snapshot.missed,
          { piece: index, start: info.start, end: info.end, reason: result.reason },
        ];
    this.publish(shown, { pending, missed, pieces: [...this.reports], delay: summarise(this.reports) });
  }

  private publish(lines: HeldLine[], patch: Partial<LiveSnapshot> = {}): void {
    const added = lines.map((line) => ({ ...line, id: this.nextLineId++ }));
    this.update({
      ...patch,
      lines: added.length > 0 ? [...this.snapshot.lines, ...added] : this.snapshot.lines,
    });
    for (const line of added) {
      for (const listener of this.lineListeners) listener(line);
    }
  }

  private interrupt(final: boolean): void {
    const state = this.snapshot.state;
    if (state === "interrupted") {
      if (final && !this.snapshot.needsTap) this.update({ needsTap: true });
      return;
    }
    if (state !== "listening") return;
    // The phrase cut off by the interruption is sent as it is.
    this.endStretch();
    this.meter.reset();
    this.update({ state: "interrupted", needsTap: final, phrase: null });
    if (!final) this.armResumeCheck();
  }

  // Ends the audio heard so far: the open phrase is cut and sent.
  private endStretch(): void {
    this.closeResampler(this.now());
    this.cutter.flush();
    this.syncPhrase();
  }

  // Waits for audio to come back by itself; if it does not, asks for a tap.
  private armResumeCheck(): void {
    this.clearResumeTimer();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    void this.source?.resume();
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (this.snapshot.state === "interrupted") this.update({ needsTap: true });
    }, AUTO_RESUME_MS);
  }

  private clearResumeTimer(): void {
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
  }

  private readonly onVisibility = () => {
    if (document.visibilityState !== "visible") return;
    if (this.snapshot.state === "interrupted" && !this.snapshot.needsTap) this.armResumeCheck();
  };

  private watchPage(on: boolean): void {
    if (typeof document === "undefined" || on === this.listeningToPage) return;
    this.listeningToPage = on;
    if (on) document.addEventListener("visibilitychange", this.onVisibility);
    else document.removeEventListener("visibilitychange", this.onVisibility);
  }

  private startWatchdog(): void {
    this.stopWatchdog();
    this.watchdog = setInterval(() => {
      if (this.snapshot.state === "listening" && this.now() - this.lastChunkAt > STALL_MS) {
        this.interrupt(false);
      }
    }, WATCHDOG_MS);
  }

  private stopWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    this.clearResumeTimer();
  }

  private finish(endedBy: NonNullable<LiveSnapshot["endedBy"]>): Promise<LiveResult> {
    if (this.stopping) return this.stopping;
    const state = this.snapshot.state;
    if (state === "idle" || state === "stopped" || state === "error") {
      return Promise.resolve(this.result());
    }
    const generation = this.generation;
    this.stopping = (async () => {
      this.stopWatchdog();
      this.watchPage(false);
      this.wakeLock.disable();
      const source = this.source;
      this.source = null;
      source?.stop();
      this.endStretch();
      this.meter.reset();
      this.update({ state: "stopping", endedBy, phrase: null, needsTap: false });
      await this.sender?.drain(STOP_DEADLINE_MS);
      if (generation !== this.generation) return this.result();
      if (this.held !== null) {
        const held = this.held;
        this.held = null;
        this.publish([held]);
      }
      this.sender?.close();
      this.update({ state: "stopped", pending: [] });
      return this.result();
    })();
    return this.stopping;
  }

  private result(): LiveResult {
    return {
      lines: [...this.snapshot.lines],
      seconds: this.getElapsed(),
      audio: this.getRecording(),
    };
  }
}

export function createLiveCaptioner(options: LiveOptions): LiveCaptioner {
  return new LiveCaptioner(options);
}
