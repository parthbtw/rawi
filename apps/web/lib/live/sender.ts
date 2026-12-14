// Sends cut pieces to the speech service one after another and hands their
// captions back in the order the pieces were spoken.
//
// - Nothing is sent before GET /health has answered, because that call
//   waits for a sleeping model to wake. Pieces cut meanwhile wait in order.
// - At most two pieces are on their way at once.
// - When the service cannot be reached (offline, or a request was cut off),
//   the piece waits, the service is asked again with growing pauses, and the
//   piece is sent again. The browser's online event wakes it at once; the
//   pauses go on meanwhile in case that event never comes.
// - A server error is tried three times in all. A refusal that cannot change
//   (for example an audio type the service does not read) is given up at once.
// - After a long quiet spell the model may have gone to sleep, so the next
//   piece first asks GET /health again.

import type { TranscribeFailure } from "@/lib/asr/client";
import type { Segment } from "@/lib/asr/contract";
import type { HealthOutcome, SpeechTransport } from "@/lib/live/service";
import { DEFAULT_SENDER_SETTINGS, type SenderSettings } from "@/lib/live/tuning";

// What the page can tell the person about the service right now.
export type ServiceStatus =
  | "idle" // nothing asked yet
  | "waking" // GET /health is waiting for the model
  | "ready"
  | "offline" // the browser has no connection
  | "unreachable" // the service did not answer; trying again
  | "unavailable"; // the service answered that its model cannot load

export type SendJob = {
  index: number;
  audio: Blob;
  seconds: number;
  // Set when the piece was handed over, in performance.now() time.
  queuedAt: number;
};

export type JobTiming = {
  queuedAt: number;
  // First and last time the piece went out, and when its answer came.
  firstSentAt: number | null;
  sentAt: number | null;
  answeredAt: number | null;
  attempts: number;
  // The piece waited for the model to wake or for the connection.
  waited: boolean;
};

export type JobResult =
  | { ok: true; job: SendJob; modelId: string; segments: Segment[]; timing: JobTiming }
  | {
      ok: false;
      job: SendJob;
      // Why its words were given up.
      reason: TranscribeFailure | "queue_full" | "stopped";
      timing: JobTiming;
    };

export type SenderEvents = {
  // Called once per piece, in the order pieces were added.
  result(result: JobResult): void;
  status(status: ServiceStatus, modelId: string | null): void;
  // A piece changed between waiting, sending and retrying.
  progress?(index: number, stage: "waiting" | "sending" | "retrying"): void;
};

type Entry = {
  job: SendJob;
  timing: JobTiming;
  state: "waiting" | "sending" | "done";
  result: JobResult | null;
  controller: AbortController | null;
};

// Failures that a second try cannot change.
const FINAL: ReadonlySet<TranscribeFailure> = new Set([
  "invalid_request",
  "audio_too_large",
  "unsupported_audio",
  "audio_too_long",
]);
// Failures that mean the service, not the piece, is in trouble.
const SERVICE_DOWN: ReadonlySet<TranscribeFailure> = new Set([
  "network",
  "timeout",
  "model_unavailable",
]);

export type SenderOptions = {
  transport: SpeechTransport;
  events: SenderEvents;
  settings?: Partial<SenderSettings>;
  now?: () => number;
  // Whether the browser says it is online, and a way to hear when it is
  // back. Both default to the browser's own.
  isOnline?: () => boolean;
  onOnline?: (listener: () => void) => () => void;
};

export class PieceSender {
  private readonly transport: SpeechTransport;
  private readonly events: SenderEvents;
  private readonly settings: SenderSettings;
  private readonly now: () => number;
  private readonly isOnline: () => boolean;
  // Pieces without a delivered result, in the order they were added.
  private entries: Entry[] = [];
  private status: ServiceStatus = "idle";
  private modelId: string | null = null;
  private healthController: AbortController | null = null;
  private healthRun = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private lastAnswerAt: number | null = null;
  private closed = false;
  private readonly stopListening: () => void;
  private drainWaiters: (() => void)[] = [];

  constructor(options: SenderOptions) {
    this.transport = options.transport;
    this.events = options.events;
    this.settings = { ...DEFAULT_SENDER_SETTINGS, ...options.settings };
    this.now = options.now ?? (() => performance.now());
    this.isOnline =
      options.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
    const onOnline =
      options.onOnline ??
      ((listener: () => void) => {
        if (typeof window === "undefined") return () => {};
        window.addEventListener("online", listener);
        return () => window.removeEventListener("online", listener);
      });
    this.stopListening = onOnline(() => this.wakeUp());
  }

  get serviceStatus(): ServiceStatus {
    return this.status;
  }

  get serviceModelId(): string | null {
    return this.modelId;
  }

  // Pieces handed over whose result has not been delivered yet.
  get pendingCount(): number {
    return this.entries.length;
  }

  // Seconds of audio waiting or on their way.
  get pendingSeconds(): number {
    let total = 0;
    for (const entry of this.entries) {
      if (entry.state !== "done") total += entry.job.seconds;
    }
    return total;
  }

  // Asks GET /health now, so a sleeping model starts waking before the
  // first piece is cut.
  warmUp(): void {
    if (this.closed || this.status === "waking" || this.status === "ready") return;
    this.checkHealth();
  }

  add(job: SendJob): void {
    if (this.closed) return;
    this.entries.push({
      job,
      timing: {
        queuedAt: job.queuedAt,
        firstSentAt: null,
        sentAt: null,
        answeredAt: null,
        attempts: 0,
        waited: this.status !== "ready",
      },
      state: "waiting",
      result: null,
      controller: null,
    });
    this.events.progress?.(job.index, "waiting");
    this.dropOverflow();
    if (
      this.status === "ready" &&
      this.lastAnswerAt !== null &&
      this.now() - this.lastAnswerAt > this.settings.idleBeforeRecheckMs &&
      !this.entries.some((entry) => entry.state === "sending")
    ) {
      // The model may have gone to sleep. Wake it before sending.
      this.setStatus("waking");
      this.checkHealth();
      return;
    }
    if (this.status === "idle") this.checkHealth();
    this.pump();
  }

  // Resolves once every piece added so far has a result, or after
  // `deadlineMs`, whichever comes first. Pieces still open then are given up.
  async drain(deadlineMs: number): Promise<void> {
    if (this.pendingCount === 0) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.giveUpAll("stopped");
        resolve();
      }, deadlineMs);
      this.drainWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  // Stops everything. Open pieces are given up without a result event.
  close(): void {
    this.closed = true;
    this.stopListening();
    this.healthController?.abort();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    for (const entry of this.entries) entry.controller?.abort();
    for (const resolve of this.drainWaiters.splice(0)) resolve();
  }

  private setStatus(status: ServiceStatus): void {
    if (status === this.status) return;
    if (this.status === "ready") {
      // Every piece not shown yet waits for the service now, also those
      // queued behind the one that failed, so their delay says nothing
      // about the normal delay.
      for (const entry of this.entries) entry.timing.waited = true;
    }
    this.status = status;
    this.events.status(status, this.modelId);
  }

  private checkHealth(): void {
    if (this.closed) return;
    if (!this.isOnline()) {
      this.goOffline();
      return;
    }
    this.healthController?.abort();
    const controller = new AbortController();
    this.healthController = controller;
    const run = ++this.healthRun;
    if (this.status !== "unreachable" && this.status !== "unavailable") {
      this.setStatus("waking");
    }
    this.transport
      .health(controller.signal)
      .then((outcome) => {
        if (controller.signal.aborted || run !== this.healthRun || this.closed) return;
        this.onHealth(outcome);
      })
      .catch(() => {
        // Aborted on purpose.
      });
  }

  private onHealth(outcome: HealthOutcome): void {
    if (outcome.ok) {
      this.failures = 0;
      this.modelId = outcome.health.model_id;
      this.lastAnswerAt = this.now();
      this.setStatus("ready");
      this.pump();
      return;
    }
    if (outcome.reason === "timeout") {
      // Still waking. Ask again at once: the wake goes on in the service.
      this.setStatus("waking");
      this.checkHealth();
      return;
    }
    if (!this.isOnline()) {
      this.goOffline();
      return;
    }
    this.setStatus(outcome.reason === "unavailable" ? "unavailable" : "unreachable");
    this.scheduleRetry();
  }

  // The browser has no connection. The online event tries again at once;
  // the usual pauses try again too, in case that event never comes.
  private goOffline(): void {
    this.setStatus("offline");
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    const delays = this.settings.retryDelaysMs;
    const delay = delays[Math.min(this.failures, delays.length - 1)];
    this.failures += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.checkHealth();
    }, delay);
  }

  // The browser is online again: try at once.
  private wakeUp(): void {
    if (this.closed) return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.status !== "ready" && this.status !== "waking") this.checkHealth();
  }

  private pump(): void {
    if (this.closed || this.status !== "ready") return;
    let sending = this.entries.filter((entry) => entry.state === "sending").length;
    for (const entry of this.entries) {
      if (sending >= this.settings.maxInFlight) break;
      if (entry.state !== "waiting") continue;
      sending += 1;
      this.send(entry);
    }
  }

  private send(entry: Entry): void {
    const controller = new AbortController();
    entry.controller = controller;
    entry.state = "sending";
    entry.timing.attempts += 1;
    const sentAt = this.now();
    entry.timing.sentAt = sentAt;
    entry.timing.firstSentAt ??= sentAt;
    this.events.progress?.(entry.job.index, "sending");
    const name = `rawi-live-${entry.job.index}.wav`;
    this.transport
      .transcribe(entry.job.audio, name, controller.signal)
      .then((outcome) => {
        if (controller.signal.aborted || this.closed || entry.state !== "sending") return;
        entry.controller = null;
        if (outcome.ok) {
          this.lastAnswerAt = this.now();
          this.failures = 0;
          entry.timing.answeredAt = this.now();
          if (outcome.modelId !== this.modelId) this.modelId = outcome.modelId;
          this.finish(entry, {
            ok: true,
            job: entry.job,
            modelId: outcome.modelId,
            segments: outcome.segments,
            timing: entry.timing,
          });
          this.pump();
          return;
        }
        this.onFailure(entry, outcome.code);
      })
      .catch(() => {
        // Aborted on purpose.
      });
  }

  private onFailure(entry: Entry, code: TranscribeFailure): void {
    if (FINAL.has(code) || (!SERVICE_DOWN.has(code) && entry.timing.attempts >= this.settings.maxAttempts)) {
      entry.timing.answeredAt = this.now();
      this.finish(entry, { ok: false, job: entry.job, reason: code, timing: entry.timing });
      this.pump();
      return;
    }
    entry.state = "waiting";
    entry.timing.waited = true;
    this.events.progress?.(entry.job.index, "retrying");
    if (SERVICE_DOWN.has(code)) {
      // Hold every piece until the service answers again. Pieces already on
      // their way finish or fail on their own. Unless the service was ready,
      // a health check or a retry is already on its way.
      if (this.status !== "ready") return;
      if (!this.isOnline()) {
        this.goOffline();
      } else if (code === "timeout") {
        this.setStatus("waking");
        this.checkHealth();
      } else {
        this.setStatus("unreachable");
        this.scheduleRetry();
      }
      return;
    }
    // A server error: try this piece again after a short pause.
    setTimeout(() => this.pump(), this.settings.retryDelaysMs[0]);
  }

  private finish(entry: Entry, result: JobResult): void {
    entry.state = "done";
    entry.result = result;
    // Results go out in order, so a fast answer waits for the ones before.
    // A delivered piece is forgotten, with its audio.
    while (this.entries.length > 0 && this.entries[0].result !== null) {
      const next = this.entries.shift() as Entry;
      this.events.result(next.result as JobResult);
    }
    if (this.entries.length === 0) {
      for (const resolve of this.drainWaiters.splice(0)) resolve();
    }
  }

  // Gives up the oldest waiting pieces while too much audio is held.
  private dropOverflow(): void {
    while (this.pendingSeconds > this.settings.maxQueuedSeconds) {
      const oldest = this.entries.find((entry) => entry.state === "waiting");
      if (!oldest) return;
      this.finish(oldest, {
        ok: false,
        job: oldest.job,
        reason: "queue_full",
        timing: oldest.timing,
      });
    }
  }

  private giveUpAll(reason: "stopped"): void {
    for (const entry of [...this.entries]) {
      if (entry.state === "done") continue;
      entry.controller?.abort();
      entry.controller = null;
      this.finish(entry, { ok: false, job: entry.job, reason, timing: entry.timing });
    }
  }
}
