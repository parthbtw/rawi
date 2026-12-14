import { MajlisApiError, type MajlisApi } from "@/lib/majlis/client";
import { isTranslationLanguage } from "@/lib/majlis/languages";
import { BACKFILL_CLAIM_S, PAGE_LINES, READER_HEARTBEAT_MS } from "@/lib/majlis/limits";
import type { LiveStatus, RoomConnection, RoomHandlers } from "@/lib/majlis/realtime";
import type { MajlisLine, MajlisRoom, MajlisRoomStatus, PublicQuestion } from "@/lib/majlis/types";

// What a phone or the stage shows of a room, kept up to date from the live
// connection, with polling while that connection is down and a slow check
// while it is up, so a missed message is found within seconds.

// Poll this often while the live connection is down.
export const FAST_POLL_MS = 2_000;
// And this often while it is up, in case a message was missed.
export const SAFETY_POLL_MS = 20_000;
export const MAX_POLL_BACKOFF_MS = 10_000;
// Polls are spread by up to this share of their interval, so a hall of
// phones does not ask in the same instant.
const POLL_JITTER = 0.25;
// A live connection that is not back after this long is opened again from
// scratch. Seen on 13 December 2026: after a Realtime restart, realtime-js
// 2.120.0 in Node tried once and then stayed "connecting".
export const RECONNECT_FIRST_MS = 10_000;
export const RECONNECT_MAX_MS = 60_000;
// Phones that lose the connection together (a hall's Wi-Fi drops) do not
// all open it again in the same moment: each waits up to this much longer.
const RECONNECT_JITTER = 0.2;
// Rounds of late joiner translation a phone asks for after picking a
// language. A busy answer is not a round.
const BACKFILL_ROUNDS = 8;
// While another phone's request translates the earlier lines, a phone asks
// again this often. The server says how long that request's claim may
// last, up to a minute, but the request usually ends long before, and a
// busy answer costs no translation. Never sooner than the floor, whatever
// the server says.
export const BUSY_RECHECK_MS = 3_000;
const BUSY_RECHECK_FLOOR_MS = 500;
// The server translates a host's lines into the languages of the phones it
// knows when the host's request begins. A phone that joins, picks a
// language or comes back while such a request is going gets its lines
// without its language. The request ends within the lines route's 30
// seconds, and its lines reach the phone by the next check at the latest,
// so for this long the phone catches up lines that arrive without its
// language.
export const LATE_LINES_MS = 60_000;
// A membership update with no answer after this long stops holding up the
// next one (see touchInTurn).
export const TOUCH_WAIT_MS = 10_000;
// And at most this many times. A host has one request going at a time, so
// one is usually enough; the second covers a failed one. After that, or
// later, a line without the language is one the server could not translate
// (a failed call or a spent budget), and asking again for each such line
// would pay for them line after line.
export const LATE_LINE_RUNS = 2;
// The questions the host chose come by live message only, so the feed asks
// the room for them when it starts, each time the live connection comes up
// (one chosen while it was down came with no message), and this often
// while it is down.
export const QUESTION_POLL_MS = 15_000;

export type FeedState = {
  lines: MajlisLine[];
  live: LiveStatus;
  roomStatus: MajlisRoomStatus | "deleted";
  phones: number;
  questions: PublicQuestion[];
  lang: string;
  // Earlier lines are being translated into the language just picked.
  catchingUp: boolean;
};

export type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

const REAL_TIMERS: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type ArrivalSource = "live" | "poll" | "backfill" | "join";

export type FeedOptions = {
  api: Pick<MajlisApi, "linesAfter" | "touch" | "backfill" | "room">;
  roomId: string;
  // Null for the stage, which reads without counting as a phone.
  readerId: string | null;
  lang: string;
  lines: MajlisLine[];
  questions?: PublicQuestion[];
  phones?: number;
  roomStatus?: MajlisRoomStatus;
  // Opens the live connection, or null when the server gave none.
  connect: ((handlers: RoomHandlers) => RoomConnection) | null;
  onChange: (state: FeedState) => void;
  // Called once per line, when it first arrives.
  onArrival?: (seq: number, source: ArrivalSource, line: MajlisLine) => void;
  timers?: Timers;
  // For tests: a number from 0 up to 1, used to spread polls.
  random?: () => number;
};

function mergeLine(old: MajlisLine | undefined, next: MajlisLine): MajlisLine {
  if (old === undefined) return next;
  return { ...old, ...next, tr: { ...old.tr, ...next.tr } };
}

export class RoomFeed {
  private readonly lines = new Map<number, MajlisLine>();
  private readonly questions = new Map<string, PublicQuestion>();
  // Every line up to this seq that the server has is held here.
  private cursor: number;
  private live: LiveStatus = "connecting";
  private roomStatus: MajlisRoomStatus | "deleted";
  private phones: number;
  private lang: string;
  private connection: RoomConnection | null = null;
  private connectionGen = 0;
  private reconnectTimer: unknown = null;
  private reconnectDelay = RECONNECT_FIRST_MS;
  private pollTimer: unknown = null;
  private heartbeatTimer: unknown = null;
  private questionTimer: unknown = null;
  private polling = false;
  private pollAgain = false;
  private failures = 0;
  private stopped = false;
  // Languages with a catch up going: one run per language at a time.
  private readonly backfilling = new Set<string>();
  private catchingUp = false;
  private everLive = false;
  // The phone may have been away: the page was in the background, or the
  // network or the live connection was down. The server translates a line
  // only into the languages of phones seen in the last 150 seconds, so lines
  // said meanwhile can lack this phone's language. After the next good
  // check, the feed says the phone is reading again and asks for them.
  private catchUp = false;
  // For a while after the phone joins, picks a language or comes back,
  // lines that arrive without its language are caught up, a few times at
  // most (see LATE_LINES_MS).
  private lateLinesTimer: unknown = null;
  private lateRunsLeft = 0;
  // A late line arrived while a catch up was going, which may have taken
  // its lines before that one was stored: one more run once it ends.
  private lateRunWaiting = false;
  // Membership updates (a new language, the heartbeat, a return) wait here
  // for the one before them.
  private touchQueue: Promise<void> = Promise.resolve();
  private readonly timers: Timers;
  private readonly random: () => number;

  constructor(private readonly options: FeedOptions) {
    this.timers = options.timers ?? REAL_TIMERS;
    this.random = options.random ?? Math.random;
    this.lang = options.lang;
    this.phones = options.phones ?? 0;
    this.roomStatus = options.roomStatus ?? "open";
    for (const question of options.questions ?? []) this.questions.set(question.id, question);
    const seqs = options.lines.map((line) => line.seq);
    this.cursor = seqs.length > 0 ? Math.min(...seqs) - 1 : -1;
    this.merge(options.lines, "join");
  }

  start(): void {
    if (this.options.connect === null) {
      this.live = "down";
    } else {
      this.openConnection();
    }
    this.schedulePoll(this.live === "down" ? 0 : FAST_POLL_MS);
    this.scheduleHeartbeat();
    this.askQuestions();
    this.watchLateLines();
    void this.backfill();
    this.emit();
  }

  // The page came back to the front or the network came back: check now.
  resume(): void {
    if (this.stopped) return;
    this.catchUp = true;
    this.schedulePoll(0);
    this.askQuestions();
    if (this.options.connect !== null && this.live !== "live") this.reconnect();
  }

  private openConnection(): void {
    const connect = this.options.connect;
    if (connect === null) return;
    const gen = (this.connectionGen += 1);
    const current = () => gen === this.connectionGen && !this.stopped;
    this.live = "connecting";
    this.connection = connect({
      onLines: (event) => {
        if (!current()) return;
        this.phones = event.phones;
        this.merge(event.lines, "live");
        this.emit();
      },
      onQuestion: (event) => {
        if (!current()) return;
        this.questions.set(event.question.id, event.question);
        this.emit();
      },
      onState: (event) => {
        if (!current()) return;
        this.roomStatus = event.status;
        if (event.status === "deleted") this.stop();
        this.emit();
      },
      onStatus: (status) => {
        if (!current()) return;
        const wasLive = this.live === "live";
        this.live = status;
        if (status === "live") {
          this.clearReconnect();
          this.reconnectDelay = RECONNECT_FIRST_MS;
          // Catch up on what was sent while connecting or reconnecting.
          if (!wasLive) {
            if (this.everLive) this.catchUp = true;
            this.everLive = true;
            this.schedulePoll(0);
            this.askQuestions();
          }
        } else {
          if (wasLive) this.schedulePoll(FAST_POLL_MS);
          this.watchReconnect();
          this.watchQuestions();
        }
        this.emit();
      },
    });
    this.watchReconnect();
  }

  // Opens the connection again if it is not live within the delay.
  private watchReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null || this.live === "live") return;
    const spread = Math.round(this.reconnectDelay * RECONNECT_JITTER * this.random());
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped || this.live === "live") return;
      this.reconnectDelay = Math.min(RECONNECT_MAX_MS, this.reconnectDelay * 2);
      this.reconnect();
    }, this.reconnectDelay + spread);
  }

  private reconnect(): void {
    this.clearReconnect();
    const old = this.connection;
    this.connection = null;
    void old?.close().catch(() => {});
    this.openConnection();
    this.emit();
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) this.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  stop(): void {
    this.stopped = true;
    this.clearReconnect();
    this.clearQuestionTimer();
    if (this.pollTimer !== null) this.timers.clearTimeout(this.pollTimer);
    if (this.heartbeatTimer !== null) this.timers.clearTimeout(this.heartbeatTimer);
    if (this.lateLinesTimer !== null) this.timers.clearTimeout(this.lateLinesTimer);
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.lateLinesTimer = null;
    const connection = this.connection;
    this.connection = null;
    void connection?.close().catch(() => {});
  }

  // The phone picked another language.
  async setLang(lang: string): Promise<void> {
    this.lang = lang;
    this.emit();
    if (this.options.readerId !== null) {
      try {
        const answer = await this.touchInTurn(this.options.readerId);
        this.phones = answer.room.phones;
      } catch (error) {
        this.noteFailure(error);
      }
    }
    this.watchLateLines();
    await this.backfill();
  }

  state(): FeedState {
    return {
      lines: [...this.lines.values()].sort((a, b) => a.seq - b.seq),
      live: this.live,
      roomStatus: this.roomStatus,
      phones: this.phones,
      questions: [...this.questions.values()].sort((a, b) =>
        (a.decided_at ?? "").localeCompare(b.decided_at ?? ""),
      ),
      lang: this.lang,
      catchingUp: this.catchingUp,
    };
  }

  private emit(): void {
    this.options.onChange(this.state());
  }

  // New lines without the phone's language start a catch up while the
  // phone watches for late lines, unless the caller asks for them itself.
  private merge(lines: MajlisLine[], source: ArrivalSource, chaseLate = true): void {
    let gap = false;
    let late = false;
    for (const line of lines) {
      if (!Number.isInteger(line.seq)) continue;
      const old = this.lines.get(line.seq);
      const merged = mergeLine(old, line);
      this.lines.set(line.seq, merged);
      if (old === undefined) {
        this.options.onArrival?.(line.seq, source, line);
        if (chaseLate && (source === "live" || source === "poll") && !merged.tr[this.lang]) late = true;
      }
    }
    while (this.lines.has(this.cursor + 1)) this.cursor += 1;
    for (const line of lines) {
      if (line.seq > this.cursor + 1) gap = true;
    }
    // A live message skipped a line: fetch what is missing now.
    if (gap && source === "live") this.schedulePoll(0);
    if (late) this.catchUpLateLines();
  }

  private schedulePoll(ms: number): void {
    if (this.stopped) return;
    if (this.polling) {
      if (ms === 0) this.pollAgain = true;
      return;
    }
    if (this.pollTimer !== null) this.timers.clearTimeout(this.pollTimer);
    const spread = ms > 0 ? Math.round(ms * POLL_JITTER * this.random()) : 0;
    this.pollTimer = this.timers.setTimeout(() => {
      this.pollTimer = null;
      void this.poll();
    }, ms + spread);
  }

  private async poll(): Promise<void> {
    if (this.stopped) return;
    this.polling = true;
    let next = this.live === "live" ? SAFETY_POLL_MS : FAST_POLL_MS;
    // A return asked for while this check runs waits for the next one, which
    // starts after it.
    let catchUp = this.catchUp;
    this.catchUp = false;
    try {
      const answer = await this.options.api.linesAfter(this.options.roomId, this.cursor, PAGE_LINES);
      // Checks that work again after failing: the phone was cut off.
      if (this.failures > 0) catchUp = true;
      this.failures = 0;
      this.phones = answer.room.phones;
      if (this.roomStatus !== "deleted") this.roomStatus = answer.room.status;
      // On a return, readAgain asks for the lines without the language once
      // the server knows the phone reads again.
      this.merge(answer.lines, "poll", !catchUp);
      // The server has nothing between the cursor and the last line it sent.
      const last = answer.lines.at(-1)?.seq;
      if (last !== undefined && last > this.cursor) this.cursor = last;
      if (answer.lines.length >= PAGE_LINES) next = 0;
      this.emit();
      if (catchUp) void this.readAgain();
    } catch (error) {
      // No need to keep catchUp: the next good check follows a failure,
      // which asks again anyway.
      this.noteFailure(error);
      this.failures += 1;
      next = Math.min(MAX_POLL_BACKOFF_MS, FAST_POLL_MS * 2 ** (this.failures - 1));
      if (error instanceof MajlisApiError && error.retryAfterMs !== undefined) {
        next = Math.min(30_000, Math.max(next, error.retryAfterMs));
      }
    } finally {
      this.polling = false;
    }
    if (this.pollAgain) {
      this.pollAgain = false;
      next = 0;
    }
    this.schedulePoll(next);
  }

  // Asks the room for the questions the host chose, and asks again in a
  // while unless the live connection is up by then.
  private askQuestions(): void {
    if (this.stopped) return;
    this.clearQuestionTimer();
    void this.options.api.room(this.options.roomId).then(
      (answer) => this.addQuestions(answer.questions),
      (error: unknown) => this.noteFailure(error),
    );
    this.watchQuestions();
  }

  private watchQuestions(): void {
    if (this.stopped || this.questionTimer !== null || this.live === "live") return;
    const spread = Math.round(QUESTION_POLL_MS * POLL_JITTER * this.random());
    this.questionTimer = this.timers.setTimeout(() => {
      this.questionTimer = null;
      if (this.live !== "live") this.askQuestions();
    }, QUESTION_POLL_MS + spread);
  }

  private clearQuestionTimer(): void {
    if (this.questionTimer !== null) this.timers.clearTimeout(this.questionTimer);
    this.questionTimer = null;
  }

  // A question the host chose is never changed afterwards, so one the feed
  // has already is kept as it is.
  private addQuestions(questions: readonly PublicQuestion[]): void {
    if (this.stopped) return;
    let added = false;
    for (const question of questions) {
      if (this.questions.has(question.id)) continue;
      this.questions.set(question.id, question);
      added = true;
    }
    if (added) this.emit();
  }

  // Tells the server the phone is reading, in the language it reads when the
  // update goes. Updates go one at a time: sent together, a change to Hindi
  // and then to Urdu could reach the server in the other order and leave it
  // translating into Hindi. The next update goes once this one is answered,
  // or once it has waited TOUCH_WAIT_MS, so one lost request holds up
  // nothing for long.
  private touchInTurn(readerId: string): Promise<{ room: MajlisRoom }> {
    const run = this.touchQueue.then(() =>
      this.options.api.touch(this.options.roomId, readerId, this.lang),
    );
    this.touchQueue = this.touchQueue.then(
      () =>
        new Promise<void>((resolve) => {
          const timer = this.timers.setTimeout(resolve, TOUCH_WAIT_MS);
          const done = () => {
            this.timers.clearTimeout(timer);
            resolve();
          };
          void run.then(done, done);
        }),
    );
    return run;
  }

  private scheduleHeartbeat(): void {
    if (this.stopped || this.options.readerId === null) return;
    this.heartbeatTimer = this.timers.setTimeout(async () => {
      this.heartbeatTimer = null;
      try {
        const answer = await this.touchInTurn(this.options.readerId as string);
        this.phones = answer.room.phones;
        this.emit();
      } catch (error) {
        this.noteFailure(error);
      }
      this.scheduleHeartbeat();
    }, READER_HEARTBEAT_MS);
  }

  // After the phone was away: says it is reading again, so the next lines
  // come in its language, then asks for the ones said meanwhile.
  private async readAgain(): Promise<void> {
    const readerId = this.options.readerId;
    if (readerId === null || this.stopped) return;
    try {
      const answer = await this.touchInTurn(readerId);
      this.phones = answer.room.phones;
      this.emit();
    } catch (error) {
      this.noteFailure(error);
      return;
    }
    this.watchLateLines();
    if (this.lacking().length > 0) await this.backfill();
  }

  // From now on the server knows the phone's language, but a request the
  // host began before may still bring lines without it.
  private watchLateLines(): void {
    if (this.stopped || this.options.readerId === null) return;
    if (this.lateLinesTimer !== null) this.timers.clearTimeout(this.lateLinesTimer);
    this.lateRunsLeft = LATE_LINE_RUNS;
    this.lateRunWaiting = false;
    this.lateLinesTimer = this.timers.setTimeout(() => {
      this.lateLinesTimer = null;
      this.lateRunsLeft = 0;
      this.lateRunWaiting = false;
    }, LATE_LINES_MS);
  }

  // A line arrived without the phone's language.
  private catchUpLateLines(): void {
    if (this.stopped || this.lateRunsLeft <= 0 || !isTranslationLanguage(this.lang)) return;
    if (this.backfilling.has(this.lang)) {
      this.lateRunWaiting = true;
      return;
    }
    this.lateRunsLeft -= 1;
    void this.backfill();
  }

  private noteFailure(error: unknown): void {
    if (error instanceof MajlisApiError && error.code === "room_not_found") {
      this.roomStatus = "deleted";
      this.emit();
      this.stop();
    }
  }

  private lacking(): MajlisLine[] {
    return [...this.lines.values()].filter((line) => !line.tr[this.lang]);
  }

  // Earlier lines in a language no phone read before: asks the server to
  // translate them, a page at a time, and waits while another phone's
  // request is doing the same work.
  //
  // One run per language at a time. A phone that comes back often has two
  // reasons to catch up at once: the page comes back to the front, then its
  // live connection comes back. A second run would only find the server's
  // claim on the language, held by the first run's request, and wait on
  // it. So the second reason finds the run going and leaves the lines to it.
  private async backfill(): Promise<void> {
    const readerId = this.options.readerId;
    const lang = this.lang;
    if (readerId === null || !isTranslationLanguage(lang)) {
      this.setCatchingUp(false);
      return;
    }
    // The run going for this language covers these lines too. The note
    // shows again if the reader came back to the language while it ran.
    if (this.backfilling.has(lang)) {
      this.setCatchingUp(this.lacking().length > 0);
      return;
    }
    this.backfilling.add(lang);
    this.setCatchingUp(this.lacking().length > 0);
    try {
      await this.backfillRounds(readerId, lang);
    } finally {
      this.backfilling.delete(lang);
      // A run for a language the reader left leaves the note to the run of
      // the language it reads now.
      if (lang === this.lang) this.setCatchingUp(false);
      // A late line came while this run was going: one more run for it.
      if (this.lateRunWaiting && lang === this.lang && !this.stopped) {
        this.lateRunWaiting = false;
        if (this.lacking().length > 0) this.catchUpLateLines();
      }
    }
  }

  private setCatchingUp(value: boolean): void {
    if (this.catchingUp === value) return;
    this.catchingUp = value;
    if (!this.stopped) this.emit();
  }

  private async backfillRounds(readerId: string, lang: string): Promise<void> {
    let rounds = 0;
    // Time spent waiting on other phones' requests since the last answer
    // that was not busy. A whole claim's time of it ends the run.
    let waited = 0;
    while (rounds < BACKFILL_ROUNDS) {
      // The run stops once the phone reads another language. Picked again
      // before that, the language keeps its run.
      if (this.stopped || lang !== this.lang || this.lacking().length === 0) return;
      let answer;
      try {
        answer = await this.options.api.backfill(this.options.roomId, readerId, lang);
      } catch (error) {
        this.noteFailure(error);
        return;
      }
      this.merge(answer.lines, "backfill");
      this.emit();
      if (answer.busy) {
        if (waited >= BACKFILL_CLAIM_S * 1000) return;
        const wait = Math.min(
          BUSY_RECHECK_MS,
          Math.max(BUSY_RECHECK_FLOOR_MS, answer.retry_after_ms ?? BUSY_RECHECK_MS),
        );
        await new Promise<void>((resolve) => {
          this.timers.setTimeout(resolve, wait);
        });
        waited += wait;
        // Fetches what the other request translated meanwhile.
        await this.refreshLacking();
        continue;
      }
      waited = 0;
      rounds += 1;
      if (!answer.remaining) {
        // The server has nothing more to translate, yet lines this phone
        // holds can still lack the language: another phone's request filled
        // them in after this phone fetched them. Fetch those once more (no
        // translation, so no spending). Not after a shortfall, when the
        // server stored nothing new.
        if (answer.reason === null && lang === this.lang && !this.stopped) {
          await this.refreshLacking();
        }
        return;
      }
    }
  }

  // Fetches again the lines that lack the language, after another phone's
  // request translated them.
  private async refreshLacking(): Promise<void> {
    const lacking = this.lacking();
    if (lacking.length === 0) return;
    let after = Math.min(...lacking.map((line) => line.seq)) - 1;
    for (let page = 0; page < 10 && after < this.cursor; page += 1) {
      try {
        const answer = await this.options.api.linesAfter(this.options.roomId, after, PAGE_LINES);
        this.merge(answer.lines, "poll");
        this.emit();
        const last = answer.lines.at(-1)?.seq;
        if (last === undefined || answer.lines.length < PAGE_LINES) return;
        after = last;
      } catch (error) {
        this.noteFailure(error);
        return;
      }
    }
  }
}
