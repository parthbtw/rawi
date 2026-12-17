// The live caption engine: microphone (or a clip) in, timed Arabic caption
// lines out, one phrase at a time. See README.md in this folder for how to
// use it from a screen.
//
// Pipeline: source (Web Audio) -> Resampler (to 16 kHz) -> PhraseCutter
// (cuts at pauses) -> 16 kHz mono WAV -> PieceSender (POST /transcribe,
// in order, with retries) -> lines with times from the start of listening.

import { PhraseCutter, type CutReason, type FrameInfo, type Piece } from "@/lib/live/cutter";
import { GLOW_SPEED, LevelMeter, SILENCE_DB } from "@/lib/live/level";
import {
  countWords,
  dropLeadingWords,
  holdTail,
  mergeShared,
  splitAfterSentence,
} from "@/lib/live/merge";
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
  INTERRUPT_GRACE_MS,
  DEFAULT_SENDER_SETTINGS,
  DIGITAL_SILENCE_MS,
  FRAME_SECONDS,
  MAX_KEPT_AUDIO_SECONDS,
  QUIET_STOP_SECONDS,
  SAMPLE_RATE,
  SESSION_LIMIT_SECONDS,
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

// What is happening now, in one word, for the logo and the status line.
// Worked out from `state`, `service`, `phrase` and `pending`; see
// activityOf below for the order in which they count.
export type LiveActivity =
  // Nothing runs and the speech model has not been asked for.
  | "off"
  // Nothing runs, and the speech model answered: it is awake.
  | "ready"
  // The speech model is waking (it can take minutes after a long rest).
  // Before a session, after warmUp(); in a session, while nobody speaks.
  | "waking"
  // Asking for the microphone, or loading the clip.
  | "starting"
  // Listening. Nobody speaks and no caption is on its way.
  | "listening"
  // Someone speaks now.
  | "hearing"
  // Nobody speaks; captions are on their way.
  | "captioning"
  // The system stopped the audio (screen locked, a call). `needsTap` says
  // whether a tap on resume() is needed.
  | "paused"
  // The speech service cannot be reached now (`service` says why). Audio is
  // kept and captioned once it answers again, for up to 10 minutes.
  | "no_connection"
  // Stopped; the last captions are on their way.
  | "finishing"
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
  // When the line arrived, in performance.now() time. Lines of one piece
  // arrive together. A screen reveals their words from this moment (see
  // reveal.ts), and shows a line that arrived long ago at once.
  arrivedAt: number;
};

// The loudness of one 20 ms frame of audio, for the voice meter and the
// gradient. Sent to onLoudness listeners about 50 times a second.
export type LoudnessFrame = {
  // The voice above the room, smoothed for a meter: 0 is the room, 1 is a
  // loud voice (30 dB above it). Rises at once, falls over about 160 ms.
  level: number;
  // The same, followed slowly (about 150 ms up, 650 ms down), for the glow
  // of a living gradient.
  glow: number;
  // Root mean square of the frame (samples from -1 to 1), not smoothed and
  // not measured against the room. For a meter that maps loudness itself,
  // such as the logo's setLoudness.
  rms: number;
  // Loudness of the frame and of the room, in dB against full scale.
  db: number;
  roomDb: number;
  // A phrase is open: someone is speaking, or pausing inside a phrase.
  speaking: boolean;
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
  // What is happening now, in one word, for the logo and the status line.
  activity: LiveActivity;
  error: LiveErrorCode | null;
  source: SourceRequest["kind"] | null;
  // The speech service: waking, ready, offline, unreachable, unavailable.
  service: ServiceStatus;
  // When `service` last changed, in performance.now() time. A screen can
  // say more once a wake runs long ("this can take a minute").
  serviceSince: number | null;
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
  // Why the session ended: a tap on Stop (or cancel), the clip's end, the
  // longest session (`maxSeconds`), or no speech for `quietStopSeconds`.
  // A screen says so and offers to start again; the lines stay in the
  // snapshot until the next start().
  endedBy: "stop" | "clip_end" | "max_length" | "no_speech" | null;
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
  // Keep only this many seconds from the start of the session, for example
  // 60 for a Voice card made from Listen. Left out: the session limit, at
  // most MAX_KEPT_AUDIO_SECONDS (10 minutes).
  keepSeconds?: number;
  // Stop by itself after this many seconds of audio. Left out, 30 minutes
  // (SESSION_LIMIT_SECONDS); null (or 0) for no limit.
  maxSeconds?: number | null;
  // Stop by itself after this many seconds of audio without speech. Left
  // out, 2 minutes (QUIET_STOP_SECONDS); null (or 0) to keep listening.
  quietStopSeconds?: number | null;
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
// At a cut without a pause, the piece before shows its words up to those
// that end this long before the audio the next piece heard too; the rest
// wait for the next piece (see onResult). Lines of the next piece that
// start up to this long after that audio are matched against them.
const HOLD_MARGIN_SECONDS = 0.3;
// At least this many words wait, so a split never shows a word the next
// piece will show again.
const MIN_HELD_WORDS = 2;
// A line that runs into that audio waits whole, rather than show the start
// of a sentence on its own, when no more than this much of it would show
// now (see holdTail). A sentence that has run longer shows its first words
// at once, so they do not wait for the next piece too, and so does the
// first caption of a session.
const SHORT_PHRASE_SECONDS = 3;

type PieceInfo = {
  start: number;
  end: number;
  reason: CutReason;
  sharedBefore: number;
  sharedAfter: number;
  speechEndAt: number;
  cutAt: number;
};

// A line before it is shown. `rest` marks the words left over after the
// first part of a line was shown; they join the next piece's first line.
type DraftLine = Omit<LiveLine, "id" | "arrivedAt"> & { rest?: boolean };

const SILENT_FRAME: LoudnessFrame = {
  level: 0,
  glow: 0,
  rms: 0,
  db: SILENCE_DB,
  roomDb: SILENCE_DB,
  speaking: false,
};

// The order in which things count, most important first: a problem with
// the session, then someone speaking (the logo follows the voice), then
// the speech service, then captions on their way.
export function activityOf(
  snapshot: Pick<LiveSnapshot, "state" | "service" | "phrase" | "pending">,
): LiveActivity {
  const { state, service } = snapshot;
  const down = service === "offline" || service === "unreachable" || service === "unavailable";
  switch (state) {
    case "error":
      return "error";
    case "starting":
      return "starting";
    case "interrupted":
      return "paused";
    case "stopping":
      return "finishing";
    case "listening":
      if (snapshot.phrase !== null) return "hearing";
      if (down) return "no_connection";
      if (service === "waking") return "waking";
      return snapshot.pending.length > 0 ? "captioning" : "listening";
    case "idle":
    case "stopped":
      if (service === "waking") return "waking";
      if (service === "ready") return "ready";
      return down ? "no_connection" : "off";
  }
}

const INITIAL: LiveSnapshot = {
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
  delay: EMPTY_SUMMARY,
  wakeLock: "off",
  noSignal: false,
  needsTap: false,
  endedBy: null,
  captureKind: null,
};

function joinWords(first: string, second: string): string {
  return [first, second].filter((part) => part !== "").join(" ");
}

// Exactly zero: what a muted or ended microphone sends. A real room never is.
function isSilent(samples: Float32Array): boolean {
  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i] !== 0) return false;
  }
  return true;
}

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
  private readonly glow = new LevelMeter(GLOW_SPEED);
  private readonly wakeLock: ScreenWakeLock;
  private readonly listeners = new Set<() => void>();
  private readonly lineListeners = new Set<(line: LiveLine) => void>();
  private readonly loudnessListeners = new Set<(frame: LoudnessFrame) => void>();
  private loudness: LoudnessFrame = SILENT_FRAME;
  private snapshot: LiveSnapshot = INITIAL;

  private generation = 0;
  private request: SourceRequest | null = null;
  private source: AudioSource | null = null;
  private sender: PieceSender | null = null;
  private cutter: PhraseCutter;
  private resampler: Resampler | null = null;
  private anchors: { sample: number; at: number }[] = [];
  private infos = new Map<number, PieceInfo>();
  private held: DraftLine | null = null;
  // The piece whose last words are held, to measure them against its own
  // speech once they show.
  private heldFrom: { piece: number; speechEndAt: number } | null = null;
  private reports: PieceReport[] = [];
  private nextLineId = 0;
  private lastChunkAt = 0;
  private zeroSince: number | null = null;
  // After an interruption: when it came, whether the source ended for good
  // (only a tap brings it back), and whether it said audio flows again.
  private interruptedAt = 0;
  private sourceEnded = false;
  private sourceResumed = false;
  // Session seconds at the last frame of an open phrase.
  private lastSpeechSeconds = 0;
  private recording: Int16Array[] = [];
  private recordedSamples = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping: Promise<LiveResult> | null = null;
  private listeningToPage = false;
  private warming: AbortController | null = null;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;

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

  // Calls `listener` with the loudness of every 20 ms frame while audio
  // flows, and once with a silent frame when it stops (pause or stop), so
  // meters come to rest. For the voice meter and the gradient: write to the
  // page directly from here, not through React state.
  onLoudness(listener: (frame: LoudnessFrame) => void): () => void {
    this.loudnessListeners.add(listener);
    return () => this.loudnessListeners.delete(listener);
  }

  // The latest loudness frame. Cheap: read it in requestAnimationFrame.
  getLoudness(): LoudnessFrame {
    return this.loudness;
  }

  // How loud the voice is right now, from 0 (the room) to 1: the `level`
  // of the latest frame.
  getLevel(): number {
    return this.loudness.level;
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

  // Wakes the speech model before anyone taps Start, for example when the
  // Listen screen opens: a sleeping model can take minutes. Asks GET /health
  // until the model answers, and shows the answer in `service` and
  // `activity`. Does nothing while a session runs, which asks on its own.
  // Asks again only while a request times out (the model is still
  // waking) and stops at the first answer: it never keeps the model awake.
  warmUp(): void {
    if (this.transport === null || this.warming !== null || this.sessionRuns()) return;
    const transport = this.transport;
    const controller = new AbortController();
    this.warming = controller;
    this.clearStaleTimer();
    if (this.snapshot.service !== "ready") this.update({ service: "waking" });
    transport.health(controller.signal).then(
      (outcome) => {
        if (this.warming !== controller) return;
        this.warming = null;
        if (this.sessionRuns()) return;
        if (outcome.ok) {
          this.update({ service: "ready", modelId: outcome.health.model_id });
          this.armStaleTimer();
        } else if (outcome.reason === "timeout") {
          // Still waking; the wake goes on in the service. Ask again.
          this.warmUp();
        } else {
          this.update({ service: outcome.reason === "unavailable" ? "unavailable" : "unreachable" });
        }
      },
      () => {
        if (this.warming === controller) this.warming = null;
      },
    );
  }

  // Starts a new session. Call it straight from a tap handler: the audio
  // context is made before the first await, as iPhone Safari requires.
  start(request: SourceRequest = { kind: "microphone" }): Promise<void> {
    if (this.sessionRuns()) return Promise.resolve();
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
    this.stopWarmUp();
    this.clearStaleTimer();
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
    this.update({
      state: "stopped",
      pending: [],
      phrase: null,
      endedBy: "stop",
      needsTap: false,
      ...this.serviceAfterSession(),
    });
  }

  // Releases the microphone, the screen lock and every timer. The engine
  // can start again afterwards (React runs effects twice in development).
  dispose(): void {
    this.stopWarmUp();
    this.clearStaleTimer();
    this.cancel();
  }

  // ---- internals ----

  private sessionRuns(): boolean {
    const state = this.snapshot.state;
    return (
      state === "starting" || state === "listening" || state === "interrupted" || state === "stopping"
    );
  }

  private stopWarmUp(): void {
    this.warming?.abort();
    this.warming = null;
  }

  // Once nothing has asked the model for a while it may be asleep again,
  // so "ready" turns back into "idle" (activity "off") rather than promise
  // captions at once. The next session or warmUp() asks again.
  private armStaleTimer(): void {
    this.clearStaleTimer();
    const idleMs =
      this.options.sender?.idleBeforeRecheckMs ?? DEFAULT_SENDER_SETTINGS.idleBeforeRecheckMs;
    this.staleTimer = setTimeout(() => {
      this.staleTimer = null;
      if (!this.sessionRuns() && this.snapshot.service === "ready") this.update({ service: "idle" });
    }, idleMs);
  }

  private clearStaleTimer(): void {
    if (this.staleTimer) clearTimeout(this.staleTimer);
    this.staleTimer = null;
  }

  // When a session ends, nothing asks the service any more. An awake model
  // stays "ready" for a while; any other state is out of date at once.
  private serviceAfterSession(): Partial<LiveSnapshot> {
    if (this.snapshot.service === "ready") {
      this.armStaleTimer();
      return {};
    }
    return { service: "idle" };
  }

  private update(patch: Partial<LiveSnapshot>): void {
    const previous = this.snapshot;
    const next = { ...previous, ...patch };
    if (next.service !== previous.service) next.serviceSince = this.now();
    next.activity = activityOf(next);
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private newCutter(): PhraseCutter {
    return new PhraseCutter(
      {
        piece: (piece) => this.onPiece(piece),
        frame: (frame) => this.onFrame(frame),
      },
      this.options.cutter,
    );
  }

  private onFrame(frame: FrameInfo): void {
    if (frame.inPhrase) this.lastSpeechSeconds = (frame.index + 1) * FRAME_SECONDS;
    this.emitLoudness({
      level: this.meter.update(frame.db, frame.floorDb),
      glow: this.glow.update(frame.db, frame.floorDb),
      rms: 10 ** (frame.db / 20),
      db: frame.db,
      roomDb: frame.floorDb,
      speaking: frame.inPhrase,
    });
  }

  // Lets the meters fall to rest when audio stops arriving.
  private quiet(): void {
    this.meter.reset();
    this.glow.reset();
    if (this.loudness === SILENT_FRAME) return;
    this.emitLoudness(SILENT_FRAME);
  }

  private emitLoudness(frame: LoudnessFrame): void {
    this.loudness = frame;
    for (const listener of this.loudnessListeners) listener(frame);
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
    this.heldFrom = null;
    this.reports = [];
    this.nextLineId = 0;
    this.zeroSince = null;
    this.sourceEnded = false;
    this.sourceResumed = false;
    this.lastSpeechSeconds = 0;
    this.recording = [];
    this.recordedSamples = 0;
    this.stopping = null;
    this.quiet();
  }

  private teardown(): void {
    this.stopWatchdog();
    this.watchPage(false);
    this.wakeLock.disable();
    const source = this.source;
    this.source = null;
    source?.stop();
    this.sender?.close();
    this.quiet();
  }

  private fail(code: LiveErrorCode): void {
    this.teardown();
    this.update({
      state: "error",
      error: code,
      phrase: null,
      needsTap: false,
      ...this.serviceAfterSession(),
    });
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
    this.sourceEnded = false;
    this.sourceResumed = false;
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
        this.sourceResumed = true;
        break;
      case "ended":
        void this.finish("clip_end");
        break;
    }
  }

  private onChunk(samples: Float32Array, sampleRate: number, at: number): void {
    const state = this.snapshot.state;
    if (state !== "listening" && state !== "interrupted" && state !== "starting") return;
    if (state === "interrupted" && !this.audioBack(samples, at)) {
      // Not part of the session: the state stays as it is.
      return;
    }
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
    const elapsed = this.getElapsed();
    const max = this.limit(this.options.maxSeconds, SESSION_LIMIT_SECONDS);
    const quiet = this.limit(this.options.quietStopSeconds, QUIET_STOP_SECONDS);
    if (max !== null && elapsed >= max) {
      void this.finish("max_length");
    } else if (
      quiet !== null &&
      this.snapshot.phrase === null &&
      elapsed - this.lastSpeechSeconds >= quiet
    ) {
      void this.finish("no_speech");
    }
  }

  // Whether a buffer heard while interrupted means the audio is back. Never
  // from a source that ended. Always once the source says audio flows
  // again. Otherwise only real sound, since a muted or ended microphone
  // still sends zeros, and only after the buffers that were already on
  // their way when the interruption came.
  private audioBack(samples: Float32Array, at: number): boolean {
    if (this.sourceEnded) return false;
    if (this.sourceResumed) return true;
    return at - this.interruptedAt >= INTERRUPT_GRACE_MS && !isSilent(samples);
  }

  // An option left out takes its default; null or 0 turns the limit off.
  private limit(value: number | null | undefined, fallback: number): number | null {
    if (value === undefined) return fallback;
    return value !== null && value > 0 ? value : null;
  }

  private checkSignal(samples: Float32Array, at: number): void {
    if (!isSilent(samples)) {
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
    const max =
      this.options.keepSeconds !== undefined && this.options.keepSeconds > 0
        ? this.options.keepSeconds
        : this.limit(this.options.maxSeconds, SESSION_LIMIT_SECONDS);
    const limit = Math.round(Math.min(max ?? MAX_KEPT_AUDIO_SECONDS, MAX_KEPT_AUDIO_SECONDS) * SAMPLE_RATE);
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
    // Words held back from the piece before show with this answer.
    const heldFrom = this.held !== null ? this.heldFrom : null;
    this.heldFrom = null;
    const shown: DraftLine[] = [];
    if (result.ok) {
      let lines: DraftLine[] = result.segments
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
          // The words held back are matched against every line that may
          // hold the shared audio, as the model can split that audio over
          // two lines or more.
          const sharedUntil = info.start + info.sharedBefore / SAMPLE_RATE + HOLD_MARGIN_SECONDS;
          let count = 1;
          while (count < lines.length && lines[count].start < sharedUntil) count += 1;
          const front = lines.slice(0, count);
          const after = front.map((line) => line.text).join(" ");
          const merged = mergeShared({
            before: held,
            after: front,
            cut: info.start + info.sharedBefore / 2 / SAMPLE_RATE,
          });
          lines = [
            ...dropLeadingWords(front, countWords(after) - countWords(merged.after)),
            ...lines.slice(count),
          ];
          // The held words that end no sentence open this piece's first
          // line, so a sentence the cut fell in shows as one line: all of
          // them when the first part of their line is on screen already,
          // else those after the last sentence they end, which shows now.
          // The words kept are the first of the held words (mergeShared).
          const parts = held.rest
            ? { first: "", second: merged.before, time: held.start }
            : splitAfterSentence(held.text, held.start, held.end, countWords(merged.before));
          if (parts.second !== "" && lines.length > 0) {
            lines[0] = {
              ...lines[0],
              start: Math.min(parts.time, lines[0].start),
              text: joinWords(parts.second, lines[0].text),
            };
            held.text = parts.first;
            held.end = parts.time;
          } else {
            held.text = merged.before;
            // Held words heard again in this piece are dropped from the end.
            if (parts.second === "" && parts.first !== "") held.end = parts.time;
          }
        }
        if (held.text !== "") shown.push(held);
      }
      if (info.sharedAfter > 0 && lines.length > 0) {
        // The next piece heard the end of this one too, so the words that
        // may lie in that audio wait for it, over as many lines as they
        // span. The words before them are shown now.
        const sharedFrom = info.end - info.sharedAfter / SAMPLE_RATE;
        const holdFrom = sharedFrom - HOLD_MARGIN_SECONDS;
        let tail = holdTail(lines, holdFrom, MIN_HELD_WORDS, SHORT_PHRASE_SECONDS);
        if (tail.shown.length === 0 && shown.length === 0 && this.snapshot.lines.length === 0) {
          // The first caption of a session never waits for a whole line.
          tail = holdTail(lines, holdFrom, MIN_HELD_WORDS);
        }
        lines = tail.shown;
        if (tail.held !== null) this.held = { ...tail.held, rest: tail.rest };
      }
      shown.push(...lines);
    } else {
      if (this.held !== null) {
        shown.push(this.held);
        this.held = null;
      }
    }
    const shownAt = this.now();
    if (heldFrom !== null) {
      // The piece the held words came from is complete only now, so its
      // delay runs to this moment, and a wait for this answer is its too.
      this.reports = this.reports.map((earlier) =>
        earlier.piece === heldFrom.piece && earlier.ok
          ? {
              ...earlier,
              delayMs: shownAt - heldFrom.speechEndAt,
              waited: earlier.waited || result.timing.waited,
            }
          : earlier,
      );
    }
    // Lines of this piece's own speech; held words of the one before are
    // measured against that one.
    const own = shown.filter((line) => line.piece === index).length;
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
      delayMs: result.ok && own > 0 ? shownAt - info.speechEndAt : null,
      attempts: result.timing.attempts,
      waited: result.timing.waited,
    };
    this.reports.push(report);
    if (this.reports.length > MAX_REPORTS) this.reports.shift();
    if (this.held !== null) this.heldFrom = { piece: index, speechEndAt: info.speechEndAt };
    const missed = result.ok
      ? this.snapshot.missed
      : [
          ...this.snapshot.missed,
          { piece: index, start: info.start, end: info.end, reason: result.reason },
        ];
    this.publish(shown, { pending, missed, pieces: [...this.reports], delay: summarise(this.reports) });
  }

  private publish(lines: DraftLine[], patch: Partial<LiveSnapshot> = {}): void {
    const arrivedAt = this.now();
    const added: LiveLine[] = lines.map((line) => ({
      id: this.nextLineId++,
      piece: line.piece,
      start: line.start,
      end: line.end,
      text: line.text,
      arrivedAt,
    }));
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
      if (final) {
        this.sourceEnded = true;
        this.sourceResumed = false;
        if (!this.snapshot.needsTap) this.update({ needsTap: true });
      }
      return;
    }
    if (state !== "listening") return;
    // The phrase cut off by the interruption is sent as it is.
    this.endStretch();
    this.quiet();
    this.interruptedAt = this.now();
    this.sourceEnded = final;
    this.sourceResumed = false;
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
      this.quiet();
      this.update({ state: "stopping", endedBy, phrase: null, needsTap: false });
      // Held words always come out with the next piece's result, even a
      // failed one or one given up at the deadline: a piece that goes on
      // from a cut without a pause is never dropped (see cutter.ts).
      await this.sender?.drain(STOP_DEADLINE_MS);
      if (generation !== this.generation) return this.result();
      this.sender?.close();
      this.update({ state: "stopped", pending: [], ...this.serviceAfterSession() });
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
