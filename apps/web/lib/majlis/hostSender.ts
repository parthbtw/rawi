import { MajlisApiError, type MajlisApi, type OutgoingLine } from "@/lib/majlis/client";
import { MAX_LINE_CHARS, MAX_LINES_PER_REQUEST } from "@/lib/majlis/limits";
import type { SendLinesResponse } from "@/lib/majlis/types";

// The host page's queue of finished lines. Lines go to the server in order,
// a few per request, at the pace the server asks for. A request that fails
// on the way is sent again with the same seq numbers, which the server
// stores once.

export type SenderTimers = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
};

const REAL_TIMERS: SenderTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export type SenderState = {
  // The seq the next line gets. Keep it with the host token, so a reloaded
  // page goes on numbering where it stopped.
  nextSeq: number;
  // Lines waiting for the server, the one in flight included.
  waiting: number;
  sent: number;
  phones: number;
  langs: string[];
  // The server is not answering; the lines wait and are sent again.
  retrying: boolean;
  // The server refused for good, such as an ended room.
  stopped: { code: string; message: string } | null;
  last: SendLinesResponse | null;
};

export type SenderOptions = {
  api: Pick<MajlisApi, "sendLines">;
  roomId: string;
  token: string;
  nextSeq: number;
  onChange: (state: SenderState) => void;
  timers?: SenderTimers;
};

export type FinishedLine = {
  ar: string;
  src?: "mic" | "clip";
  start?: number | null;
  end?: number | null;
};

// Splits text longer than the server takes at the last space before the
// limit.
export function splitLongText(text: string, max = MAX_LINE_CHARS): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while ([...rest].length > max) {
    const chars = [...rest];
    const head = chars.slice(0, max).join("");
    const space = head.lastIndexOf(" ");
    const cut = space > max / 2 ? space : head.length;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest !== "") parts.push(rest);
  return parts;
}

const RETRY_BASE_MS = 500;
// Keeps the next send just behind the server's pace check.
const PACE_MARGIN_MS = 25;
const RETRY_MAX_MS = 8_000;

export class HostSender {
  private readonly queue: OutgoingLine[] = [];
  private readonly timers: SenderTimers;
  private nextSeq: number;
  private sent = 0;
  private phones = 0;
  private langs: string[] = [];
  private inFlight = false;
  private notBefore = 0;
  private failures = 0;
  private timer: unknown = null;
  private stopped: SenderState["stopped"] = null;
  private last: SendLinesResponse | null = null;
  private closed = false;

  constructor(private readonly options: SenderOptions) {
    this.timers = options.timers ?? REAL_TIMERS;
    this.nextSeq = options.nextSeq;
  }

  // Queues a finished line. Returns the seq numbers it got.
  push(line: FinishedLine): number[] {
    if (this.closed || this.stopped !== null) return [];
    const seqs: number[] = [];
    for (const part of splitLongText(line.ar)) {
      const seq = this.nextSeq;
      this.nextSeq += 1;
      this.queue.push({
        seq,
        ar: part,
        src: line.src ?? "mic",
        start: line.start ?? null,
        end: line.end ?? null,
      });
      seqs.push(seq);
    }
    this.emit();
    this.pump();
    return seqs;
  }

  close(): void {
    this.closed = true;
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  state(): SenderState {
    return {
      nextSeq: this.nextSeq,
      waiting: this.queue.length,
      sent: this.sent,
      phones: this.phones,
      langs: this.langs,
      retrying: this.failures > 0,
      stopped: this.stopped,
      last: this.last,
    };
  }

  private emit(): void {
    this.options.onChange(this.state());
  }

  private pump(): void {
    if (this.closed || this.inFlight || this.stopped !== null || this.queue.length === 0) return;
    const wait = this.notBefore - this.timers.now();
    if (wait > 0) {
      if (this.timer === null) {
        this.timer = this.timers.setTimeout(() => {
          this.timer = null;
          this.pump();
        }, wait);
      }
      return;
    }
    void this.send(this.queue.slice(0, MAX_LINES_PER_REQUEST));
  }

  private async send(batch: OutgoingLine[]): Promise<void> {
    this.inFlight = true;
    try {
      const answer = await this.options.api.sendLines(this.options.roomId, this.options.token, batch);
      this.queue.splice(0, batch.length);
      this.sent += batch.length;
      this.failures = 0;
      this.phones = answer.phones;
      this.langs = answer.langs;
      this.last = answer;
      // The answer comes back after the lines were broadcast, so the next
      // broadcast waits one gap from now, however long translating took. The
      // server counts its pace from the last delivery too.
      this.notBefore = this.timers.now() + answer.gap_ms + PACE_MARGIN_MS;
    } catch (error) {
      this.handleFailure(error, batch);
    } finally {
      this.inFlight = false;
    }
    this.emit();
    this.pump();
  }

  private handleFailure(error: unknown, batch: OutgoingLine[]): void {
    const now = this.timers.now();
    if (!(error instanceof MajlisApiError)) {
      this.failures += 1;
      this.notBefore = now + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures);
      return;
    }
    if (error.code === "too_soon" || error.code === "rate_limited") {
      this.notBefore = now + (error.retryAfterMs ?? 1_000);
      return;
    }
    if (error.status === 0 || error.status >= 500) {
      this.failures += 1;
      this.notBefore = now + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures);
      return;
    }
    if (error.status === 400 || error.status === 413) {
      // These lines can never be taken. Drop them so the rest go on.
      this.queue.splice(0, batch.length);
      return;
    }
    // Forbidden, ended, deleted or full: nothing more can be sent.
    this.stopped = { code: error.code, message: error.message };
  }
}
