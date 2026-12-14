import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMajlisApi, MajlisApiError } from "@/lib/majlis/client";
import {
  FAST_POLL_MS,
  LATE_LINES_MS,
  QUESTION_POLL_MS,
  RECONNECT_FIRST_MS,
  RECONNECT_MAX_MS,
  RoomFeed,
  SAFETY_POLL_MS,
  TOUCH_WAIT_MS,
  type FeedState,
} from "@/lib/majlis/feed";
import { HostSender, splitLongText, type SenderState } from "@/lib/majlis/hostSender";
import { BACKFILL_CLAIM_S, BACKFILL_LINES, PAGE_LINES, READER_HEARTBEAT_MS } from "@/lib/majlis/limits";
import {
  connectRoom,
  isLinesEvent,
  isQuestionEvent,
  isStateEvent,
  realtimeEndpoint,
  type RoomHandlers,
} from "@/lib/majlis/realtime";

// A stand-in for Supabase's Realtime client: it records the channel the
// page asks for and lets a test play the subscription's status.
const realtimeChannels = vi.hoisted(
  () => [] as { topic: string; options: unknown; status: (status: string) => void }[],
);
vi.mock("@supabase/realtime-js", () => ({
  RealtimeClient: class {
    channel(topic: string, options: unknown) {
      const record: (typeof realtimeChannels)[number] = { topic, options, status: () => {} };
      realtimeChannels.push(record);
      const channel = {
        on: () => channel,
        subscribe: (callback: (status: string) => void) => {
          record.status = callback;
          return channel;
        },
        unsubscribe: async () => "ok",
      };
      return channel;
    }
    removeChannel() {
      return Promise.resolve("ok");
    }
    disconnect() {}
  },
}));
import type {
  LinesAfterResponse,
  MajlisLine,
  MajlisRoom,
  PublicQuestion,
  RoomResponse,
  SendLinesResponse,
} from "@/lib/majlis/types";

const ROOM_ID = "0b6f8f0e-8a8e-4d0c-9d43-1f0a2b3c4d5e";
const READER_ID = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function line(seq: number, tr: Record<string, string> = {}): MajlisLine {
  return { seq, ar: `سطر ${seq}`, tr, terms: [], src: "mic", start: null, end: null };
}

function question(id: string): PublicQuestion {
  return { id, lang: "en", text: "Why?", ar: "لماذا؟", decided_at: `2026-12-14T00:00:0${id.length}Z` };
}

function roomInfo(): MajlisRoom {
  return {
    id: ROOM_ID,
    code: "123456",
    topic: "majlis-x",
    title: null,
    status: "open",
    created_at: "",
    expires_at: null,
    saved: false,
    line_count: 0,
    phones: 5,
    langs: [],
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Majlis API client", () => {
  it("sends JSON with the host token and turns errors into MajlisApiError", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        { error: { code: "too_soon", message: "wait", retry_after_ms: 300 } },
        { status: 429 },
      ),
    );
    const api = createMajlisApi({ baseUrl: "https://rawi.example/", fetchImpl });
    const failure = await api.sendLines(ROOM_ID, "token", [{ seq: 0, ar: "نص" }]).catch((e) => e);
    expect(failure).toBeInstanceOf(MajlisApiError);
    expect(failure).toMatchObject({ status: 429, code: "too_soon", retryAfterMs: 300 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://rawi.example/api/majlis/rooms/${ROOM_ID}/lines`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token");

    const offline = createMajlisApi({
      fetchImpl: async () => {
        throw new TypeError("offline");
      },
    });
    await expect(offline.room(ROOM_ID)).rejects.toMatchObject({ status: 0, code: "network" });
  });
});

describe("Majlis live events", () => {
  it("accepts only the agreed message shapes", () => {
    expect(isLinesEvent({ v: 1, lines: [], phones: 0 })).toBe(true);
    expect(isLinesEvent({ v: 2, lines: [] })).toBe(false);
    expect(isQuestionEvent({ v: 1, question: { id: "q" } })).toBe(true);
    expect(isStateEvent({ v: 1, status: "ended" })).toBe(true);
    expect(isStateEvent({ v: 1, status: "gone" })).toBe(false);
    expect(realtimeEndpoint("https://ref.supabase.co/")).toBe("wss://ref.supabase.co/realtime/v1");
    expect(realtimeEndpoint("http://127.0.0.1:54421")).toBe("ws://127.0.0.1:54421/realtime/v1");
  });
});

function feedSetup(
  options: {
    lines?: MajlisLine[];
    lang?: string;
    serverLines?: MajlisLine[];
    readerId?: string | null;
    random?: () => number;
    // No live connection at all: the feed only polls.
    offline?: boolean;
  } = {},
) {
  const serverLines = options.serverLines ?? [];
  // The questions the host chose, as the room's page gives them.
  const serverQuestions: PublicQuestion[] = [];
  const api = {
    linesAfter: vi.fn(
      async (_room: string, after: number, limit?: number): Promise<LinesAfterResponse> => ({
        room: { status: "open", line_count: serverLines.length, phones: 4 },
        lines: serverLines.filter((item) => item.seq > after).slice(0, limit),
      }),
    ),
    touch: vi.fn(async () => ({ room: roomInfo() })),
    backfill: vi.fn(async () => ({ lines: [], busy: false, remaining: false, reason: null })),
    room: vi.fn(
      async (): Promise<RoomResponse> => ({
        room: roomInfo(),
        questions: [...serverQuestions],
        realtime: null,
      }),
    ),
  };
  let handlers: RoomHandlers | null = null;
  const close = vi.fn(async () => {});
  const connect = vi.fn((given: RoomHandlers) => {
    handlers = given;
    return { close };
  });
  const states: FeedState[] = [];
  const arrivals: [number, string][] = [];
  const feed = new RoomFeed({
    api,
    roomId: ROOM_ID,
    readerId: options.readerId === undefined ? READER_ID : options.readerId,
    lang: options.lang ?? "en",
    lines: options.lines ?? [],
    connect: options.offline ? null : connect,
    onChange: (state) => states.push(state),
    onArrival: (seq, source) => arrivals.push([seq, source]),
    random: options.random ?? (() => 0),
  });
  return {
    feed,
    api,
    close,
    connect,
    states,
    arrivals,
    serverLines,
    serverQuestions,
    handlers: () => handlers as unknown as RoomHandlers,
    latest: () => states.at(-1) as FeedState,
  };
}

describe("Majlis room feed", () => {
  it("shows live lines and fetches a line the live connection skipped", async () => {
    const setup = feedSetup({ lines: [line(0, { en: "Zero" })], serverLines: [line(0, { en: "Zero" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    setup.api.linesAfter.mockClear();

    // Line 1 never arrived live; line 2 did.
    setup.serverLines.push(line(1, { en: "One" }), line(2, { en: "Two" }));
    setup.handlers().onLines({ v: 1, lines: [line(2, { en: "Two" })], phones: 7 });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.linesAfter).toHaveBeenCalledWith(ROOM_ID, 0, 100);
    expect(setup.latest().lines.map((item) => item.seq)).toEqual([0, 1, 2]);
    expect(setup.arrivals).toContainEqual([2, "live"]);
    expect(setup.arrivals).toContainEqual([1, "poll"]);
  });

  it("polls every few seconds while the live connection is down, and slowly while it is up", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onStatus("down");
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS * 3 + 10);
    const whileDown = setup.api.linesAfter.mock.calls.length;
    expect(whileDown).toBeGreaterThanOrEqual(3);

    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    const afterReconnect = setup.api.linesAfter.mock.calls.length;
    expect(afterReconnect).toBe(whileDown + 1);
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS - 100);
    expect(setup.api.linesAfter.mock.calls.length).toBe(afterReconnect);
    await vi.advanceTimersByTimeAsync(200);
    expect(setup.api.linesAfter.mock.calls.length).toBe(afterReconnect + 1);
  });

  it("opens the live connection again when it stays down, and ignores the old one", async () => {
    const setup = feedSetup({ serverLines: [line(0)] });
    setup.feed.start();
    const first = setup.handlers();
    first.onStatus("live");
    first.onStatus("down");
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS - 100);
    expect(setup.connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(setup.connect).toHaveBeenCalledTimes(2);
    expect(setup.close).toHaveBeenCalledTimes(1);
    expect(setup.latest().live).toBe("connecting");

    // A late message on the old connection changes nothing.
    first.onStatus("live");
    first.onLines({ v: 1, lines: [line(5)], phones: 99 });
    expect(setup.latest().live).toBe("connecting");
    expect(setup.latest().lines.some((item) => item.seq === 5)).toBe(false);

    // The new one comes up: no more reopening.
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS * 10);
    expect(setup.connect).toHaveBeenCalledTimes(2);
    expect(setup.latest().live).toBe("live");
    expect(setup.latest().lines.map((item) => item.seq)).toEqual([0]);
  });

  it("checks at once when the page comes back, and reopens a connection that is not live", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();

    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(1);
    expect(setup.connect).toHaveBeenCalledTimes(1);

    setup.handlers().onStatus("down");
    setup.feed.resume();
    expect(setup.connect).toHaveBeenCalledTimes(2);
  });

  it("merges translations that arrive later and says the phone is still reading", async () => {
    const setup = feedSetup({ lines: [line(0, { en: "Zero" })] });
    setup.feed.start();
    setup.handlers().onLines({ v: 1, lines: [line(0, { hi: "शून्य" })], phones: 2 });
    expect(setup.latest().lines[0].tr).toEqual({ en: "Zero", hi: "शून्य" });
    await vi.advanceTimersByTimeAsync(READER_HEARTBEAT_MS + 10);
    expect(setup.api.touch).toHaveBeenCalledWith(ROOM_ID, READER_ID, "en");
    expect(setup.states.some((state) => state.phones === 5)).toBe(true);
  });

  it("asks for earlier lines in a new language and waits while another phone does it", async () => {
    const setup = feedSetup({ lines: [line(0), line(1)], lang: "en" });
    setup.api.backfill
      .mockResolvedValueOnce({ lines: [], busy: true, retry_after_ms: 1000, remaining: true, reason: null } as never)
      .mockResolvedValueOnce({ lines: [], busy: false, remaining: false, reason: null } as never);
    setup.serverLines.push(line(0, { ur: "صفر" }), line(1, { ur: "ایک" }));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);
    const changed = setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(1_100);
    await changed;
    expect(setup.api.touch).toHaveBeenCalledWith(ROOM_ID, READER_ID, "ur");
    expect(setup.api.backfill).toHaveBeenCalledWith(ROOM_ID, READER_ID, "ur");
    expect(setup.latest().lines.map((item) => item.tr.ur)).toEqual(["صفر", "ایک"]);
  });

  it("stops when the room is deleted, and keeps approved questions", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onQuestion?.({
      v: 1,
      question: { id: "q1", lang: "en", text: "Why?", ar: "لماذا؟", decided_at: "t" },
    });
    expect(setup.latest().questions).toHaveLength(1);
    setup.handlers().onState?.({ v: 1, status: "deleted" });
    expect(setup.latest().roomStatus).toBe("deleted");
    expect(setup.close).toHaveBeenCalled();
    const calls = setup.api.linesAfter.mock.calls.length;
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS * 2);
    expect(setup.api.linesAfter.mock.calls.length).toBe(calls);
  });
});

describe("Majlis room feed, questions", () => {
  it("asks for the chosen questions when it starts and each time the live connection comes up", async () => {
    const setup = feedSetup();
    setup.serverQuestions.push(question("q1"));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledWith(ROOM_ID);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1"]);

    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(2);

    // A question chosen while the connection was down came with no message.
    setup.handlers().onStatus("down");
    setup.serverQuestions.push(question("q22"));
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(3);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1", "q22"]);

    // While the connection stays up, questions come by message only.
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS * 4);
    expect(setup.api.room).toHaveBeenCalledTimes(3);
    setup.feed.stop();
  });

  it("asks for the chosen questions every 15 seconds while the live connection is down", async () => {
    const setup = feedSetup({ offline: true });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.room).toHaveBeenCalledTimes(1);
    expect(setup.latest().questions).toEqual([]);

    setup.serverQuestions.push(question("q1"));
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS - 100);
    expect(setup.api.room).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(setup.api.room).toHaveBeenCalledTimes(2);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1"]);

    // Asked again, a question it has already is kept once.
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS);
    expect(setup.api.room).toHaveBeenCalledTimes(3);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1"]);
    setup.feed.stop();
  });

  it("asks every 15 seconds once the live connection drops, until it is back", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(2);

    setup.handlers().onStatus("down");
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS + 10);
    expect(setup.api.room).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS);
    expect(setup.api.room).toHaveBeenCalledTimes(4);

    // The connection opened again in the meantime comes up.
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS * 3);
    expect(setup.api.room).toHaveBeenCalledTimes(5);
    setup.feed.stop();
  });

  it("keeps a question that came by message and again from the room once", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onQuestion?.({ v: 1, question: question("q1") });
    setup.serverQuestions.push(question("q1"));
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(2);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1"]);
    setup.feed.stop();
  });

  it("asks again when the page comes back to the front", async () => {
    const setup = feedSetup();
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(2);
    setup.serverQuestions.push(question("q1"));
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.room).toHaveBeenCalledTimes(3);
    expect(setup.latest().questions.map((item) => item.id)).toEqual(["q1"]);
    setup.feed.stop();
  });

  it("says the room is gone when the room's page no longer has it", async () => {
    const setup = feedSetup();
    setup.api.room.mockRejectedValue(new MajlisApiError("gone", 404, "room_not_found"));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest().roomStatus).toBe("deleted");
    expect(vi.getTimerCount()).toBe(0);
  });
});

function sent(lines: { seq: number }[], gap = 400): SendLinesResponse {
  return {
    lines: lines.map((item) => line(item.seq)),
    delivered: true,
    translated: "all",
    reason: null,
    phones: 3,
    langs: ["en"],
    gap_ms: gap,
  };
}

function senderSetup(start = 0) {
  const api = {
    sendLines: vi.fn(async (_room: string, _token: string, lines: { seq: number }[]) => sent(lines)),
  };
  const states: SenderState[] = [];
  const sender = new HostSender({
    api,
    roomId: ROOM_ID,
    token: "token",
    nextSeq: start,
    onChange: (state) => states.push(state),
  });
  return { sender, api, latest: () => states.at(-1) as SenderState };
}

describe("Majlis room feed, coming back", () => {
  // While no phone read the language, the server stored lines without it.
  const missed = () => [line(1), line(2)];
  const translated = { lines: [line(1, { hi: "एक" }), line(2, { hi: "दो" })], busy: false, remaining: false, reason: null };

  it("says it is reading again and asks for the lines said while the page was in the background", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.touch.mockClear();
    expect(setup.api.backfill).not.toHaveBeenCalled();

    setup.serverLines.push(...missed());
    setup.api.backfill.mockResolvedValueOnce(translated as never);
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).toHaveBeenCalledWith(ROOM_ID, READER_ID, "hi");
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.backfill).toHaveBeenCalledWith(ROOM_ID, READER_ID, "hi");
    expect(setup.api.touch.mock.invocationCallOrder[0]).toBeLessThan(
      setup.api.backfill.mock.invocationCallOrder[0],
    );
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    setup.feed.stop();
  });

  it("asks once for each return, not on every check, when the room cannot translate", async () => {
    const setup = feedSetup({ lang: "ur", lines: [line(0)], serverLines: [line(0)] });
    setup.api.backfill.mockResolvedValue({ lines: [], busy: false, remaining: false, reason: "budget" } as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    // Once on opening, for the line it lacks.
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS * 3);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS * 3);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);
    setup.feed.stop();
  });

  it("asks when the live connection comes back, but not when it first comes up", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).not.toHaveBeenCalled();
    // Later, once lines on their way when the phone joined have come.
    await vi.advanceTimersByTimeAsync(LATE_LINES_MS);
    setup.api.touch.mockClear();

    setup.handlers().onStatus("down");
    setup.serverLines.push(...missed());
    setup.api.backfill.mockResolvedValueOnce(translated as never);
    // The lines come by polling while the connection is down, and the phone
    // asks for them in its language once the connection is back.
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS + 10);
    expect(setup.api.backfill).not.toHaveBeenCalled();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    setup.feed.stop();
  });

  it("asks when its checks work again after failing", async () => {
    const setup = feedSetup({
      offline: true,
      lang: "hi",
      lines: [line(0, { hi: "शून्य" })],
      serverLines: [line(0, { hi: "शून्य" }), ...missed()],
    });
    const realLinesAfter = setup.api.linesAfter.getMockImplementation();
    setup.api.linesAfter
      .mockRejectedValueOnce(new MajlisApiError("down", 0, "network"))
      .mockRejectedValueOnce(new MajlisApiError("down", 0, "network"))
      .mockImplementation(realLinesAfter as never);
    setup.api.backfill.mockResolvedValueOnce(translated as never);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS * 4);
    expect(setup.api.linesAfter.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    setup.feed.stop();
  });

  it("leaves the big screen and Arabic only phones as they are", async () => {
    const stage = feedSetup({ readerId: null, lines: [line(0)], serverLines: [line(0), ...missed()] });
    stage.feed.start();
    stage.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    stage.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(stage.api.touch).not.toHaveBeenCalled();
    expect(stage.api.backfill).not.toHaveBeenCalled();
    stage.feed.stop();

    const arabic = feedSetup({ lang: "ar", lines: [line(0)], serverLines: [line(0), ...missed()] });
    arabic.feed.start();
    arabic.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    arabic.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    // It still says it is reading, so the room counts it.
    expect(arabic.api.touch).toHaveBeenCalledWith(ROOM_ID, READER_ID, "ar");
    expect(arabic.api.backfill).not.toHaveBeenCalled();
    arabic.feed.stop();
  });
});

describe("Majlis room feed, lines another phone filled in", () => {
  it("picks up translations another phone added when it switches language", async () => {
    // A Hindi phone already filled in the earlier lines, so the server has
    // nothing left to translate when this English reader picks Hindi.
    const setup = feedSetup({
      lang: "en",
      lines: [line(0, { en: "Zero" }), line(1, { en: "One" })],
      serverLines: [line(0, { en: "Zero", hi: "शून्य" }), line(1, { en: "One", hi: "एक" })],
    });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();

    const changed = setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(10);
    await changed;
    expect(setup.api.backfill).toHaveBeenCalledWith(ROOM_ID, READER_ID, "hi");
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).toHaveBeenCalledWith(ROOM_ID, -1, PAGE_LINES);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक"]);
    setup.feed.stop();
  });

  it("picks up translations another phone added while this one was away", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10 + LATE_LINES_MS);
    // Lines 1 and 2 came by message while no phone read Hindi; another Hindi
    // phone's request has filled them in by the time this one comes back.
    setup.handlers().onLines({ v: 1, lines: [line(1), line(2)], phones: 2 });
    setup.serverLines.push(line(1, { hi: "एक" }), line(2, { hi: "दो" }));
    setup.api.linesAfter.mockClear();

    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).toHaveBeenLastCalledWith(ROOM_ID, 0, PAGE_LINES);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    setup.feed.stop();
  });

  it("fetches nothing more when no line lacks the language", async () => {
    const setup = feedSetup({ lang: "en", lines: [line(0, { en: "Zero" })], serverLines: [line(0, { en: "Zero" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();
    setup.api.backfill.mockResolvedValueOnce({
      lines: [line(0, { en: "Zero", hi: "शून्य" })],
      busy: false,
      remaining: false,
      reason: null,
    } as never);

    const changed = setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(10);
    await changed;
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).not.toHaveBeenCalled();
    setup.feed.stop();
  });

  it("fetches nothing more after a shortfall, when the server stored nothing new", async () => {
    const setup = feedSetup({ lang: "en", lines: [line(0, { en: "Zero" })], serverLines: [line(0, { en: "Zero" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();
    setup.api.backfill.mockResolvedValueOnce({ lines: [], busy: false, remaining: false, reason: "budget" } as never);

    const changed = setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(10);
    await changed;
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).not.toHaveBeenCalled();
    setup.feed.stop();
  });
});

// The server's side of earlier lines, as the database does it: newest
// lines first, a page at a time. A request claims the language for
// BACKFILL_CLAIM_S seconds and gives its claim back once its lines are
// translated; a request that finds the claim held is told how long the
// claim may still last.
function serveEarlierLines(setup: ReturnType<typeof feedSetup>, translateMs: number) {
  const claims = new Map<string, number>();
  const answers: { lang: string; busy: boolean; seqs: number[]; wait?: number }[] = [];
  const todoFor = (lang: string) =>
    setup.serverLines
      .filter((item) => !item.tr[lang])
      .map((item) => item.seq)
      .sort((a, b) => b - a)
      .slice(0, BACKFILL_LINES);
  const translate = (lang: string, todo: number[]) =>
    todo.map((seq) => {
      const index = setup.serverLines.findIndex((item) => item.seq === seq);
      const old = setup.serverLines[index];
      setup.serverLines[index] = { ...old, tr: { ...old.tr, [lang]: `${lang} ${seq}` } };
      return setup.serverLines[index];
    });
  setup.api.backfill.mockImplementation((async (_room: string, _reader: string, lang: string) => {
    const now = Date.now();
    const claimedAt = claims.get(lang);
    if (claimedAt !== undefined && now < claimedAt + BACKFILL_CLAIM_S * 1000) {
      const wait = claimedAt + BACKFILL_CLAIM_S * 1000 - now;
      answers.push({ lang, busy: true, seqs: [], wait });
      return { lines: [], busy: true, retry_after_ms: wait, remaining: true, reason: null };
    }
    claims.set(lang, now);
    const todo = todoFor(lang);
    await new Promise((resolve) => setTimeout(resolve, translateMs));
    const lines = translate(lang, todo);
    if (claims.get(lang) === now) claims.delete(lang);
    answers.push({ lang, busy: false, seqs: todo });
    lines.sort((a, b) => a.seq - b.seq);
    return { lines, busy: false, remaining: todo.length === BACKFILL_LINES, reason: null };
  }) as never);
  // Another phone's request claims the language now and is done after ms.
  const otherPhone = (lang: string, ms: number) => {
    const claimedAt = Date.now();
    claims.set(lang, claimedAt);
    const todo = todoFor(lang);
    setTimeout(() => {
      translate(lang, todo);
      if (claims.get(lang) === claimedAt) claims.delete(lang);
    }, ms);
  };
  return { answers, otherPhone };
}

// A backfill answer the test sends when it chooses.
function heldAnswer(setup: ReturnType<typeof feedSetup>) {
  let send: (answer: unknown) => void = () => {};
  setup.api.backfill.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        send = resolve;
      }) as never,
  );
  return (answer: unknown) => send(answer);
}

describe("Majlis room feed, one catch up per language", () => {
  const nothingLeft = { lines: [], busy: false, remaining: false, reason: null };
  const moreLeft = { lines: [], busy: false, remaining: true, reason: null };
  const hindiOf = (setup: ReturnType<typeof feedSetup>) => setup.latest().lines.map((item) => item.tr.hi ?? null);
  // A phone that finds the work claimed asks again this often. Written out
  // here, not read from the feed, so a longer wait fails these tests.
  const RECHECK_MS = 3_000;

  it("asks once per page when the page and the live connection come back together", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    const { answers } = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    // While the phone was away, 90 lines came that no phone read in Hindi:
    // three pages for the server.
    for (let seq = 1; seq <= 90; seq += 1) setup.serverLines.push(line(seq));

    // The page comes back to the front, then its live connection comes back.
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    setup.handlers().onStatus("down");
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).toHaveBeenCalledTimes(2);

    // Each page is translated in a second, and none waits on a claim.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(answers.map((answer) => [answer.busy, answer.seqs.length])).toEqual([
      [false, 40],
      [false, 40],
      [false, 10],
    ]);
    expect(setup.api.backfill).toHaveBeenCalledTimes(3);
    expect(setup.latest().lines).toHaveLength(91);
    expect(hindiOf(setup).every((text) => text !== null)).toBe(true);
    setup.feed.stop();
  });

  it("starts no second run for its language while one is going", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    const send = heldAnswer(setup);
    setup.serverLines.push(line(1), line(2));

    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    // The live connection comes back, the page comes back once more and the
    // reader taps the language it reads already.
    setup.handlers().onStatus("down");
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    await setup.feed.setLang("hi");
    expect(setup.api.touch).toHaveBeenCalledTimes(4);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    send({ lines: [line(1, { hi: "एक" }), line(2, { hi: "दो" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(hindiOf(setup)).toEqual(["शून्य", "एक", "दो"]);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    setup.feed.stop();
  });

  it("starts a run for a newly picked language at once, and the old run stops", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const sendHindi = heldAnswer(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    const sendUrdu = heldAnswer(setup);
    const changed = setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);
    expect(setup.api.backfill).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "ur");

    // The Hindi run ends while the Urdu one is going: Urdu keeps its run.
    sendHindi(moreLeft);
    await vi.advanceTimersByTimeAsync(10);
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);

    sendUrdu({ lines: [line(0, { ur: "صفر" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    await changed;
    expect(setup.api.backfill.mock.calls.map((call) => (call as unknown[])[2])).toEqual(["hi", "ur"]);
    expect(setup.latest().lines.map((item) => item.tr.ur)).toEqual(["صفر"]);
    setup.feed.stop();
  });

  it("keeps the run when the reader picks its language again before the run stops", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    const { answers } = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    for (let seq = 1; seq <= 50; seq += 1) setup.serverLines.push(line(seq));
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    // A wrong tap on Arabic, then back to Hindi while the first page is
    // being translated.
    await setup.feed.setLang("ar");
    const back = setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(2_100);
    expect(answers.map((answer) => [answer.lang, answer.busy, answer.seqs.length])).toEqual([
      ["hi", false, 40],
      ["hi", false, 10],
    ]);
    expect(hindiOf(setup).every((text) => text !== null)).toBe(true);
    setup.feed.stop();
    await back;
  });

  it("fetches nothing more for a language the reader left while its request was out", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0), line(1)], serverLines: [line(0), line(1)] });
    const send = heldAnswer(setup);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();

    await setup.feed.setLang("ar");
    send({ lines: [line(0, { hi: "शून्य" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).not.toHaveBeenCalled();
    setup.feed.stop();
  });

  it("starts a new run for a language picked again after its run stopped", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const sendHindi = heldAnswer(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    await setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(10);
    // The Hindi run stops at its next round, as the phone reads Urdu.
    sendHindi(moreLeft);
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);

    await setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill.mock.calls.map((call) => (call as unknown[])[2])).toEqual(["hi", "ur", "hi"]);
    setup.feed.stop();
  });

  // Each way a run can end, and what makes it end that way. After each, the
  // page comes back with a new line that lacks Hindi: a new run must start,
  // so no run leaves its language marked as going.
  const endings: [string, (setup: ReturnType<typeof feedSetup>) => void][] = [
    [
      "every line has the language (another phone filled them in while it waited)",
      (setup) => {
        setup.api.backfill.mockResolvedValueOnce({
          lines: [],
          busy: true,
          retry_after_ms: 1_000,
          remaining: true,
          reason: null,
        } as never);
        setup.serverLines[0] = line(0, { hi: "शून्य" });
      },
    ],
    [
      "the server has nothing more to translate",
      (setup) => {
        setup.api.backfill.mockResolvedValueOnce({ ...nothingLeft, lines: [line(0, { hi: "शून्य" })] } as never);
      },
    ],
    [
      "a shortfall",
      (setup) => {
        setup.api.backfill.mockResolvedValueOnce({ ...nothingLeft, reason: "budget" } as never);
      },
    ],
    [
      "a failed request",
      (setup) => {
        setup.api.backfill.mockRejectedValueOnce(new MajlisApiError("down", 0, "network"));
      },
    ],
    [
      "its rounds used up",
      (setup) => {
        for (let round = 0; round < 8; round += 1) setup.api.backfill.mockResolvedValueOnce(moreLeft as never);
      },
    ],
  ];

  it.each(endings)("starts a new run after one that ended because %s", async (_ending, arrange) => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    arrange(setup);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(1_100);
    const before = setup.api.backfill.mock.calls.length;
    expect(before).toBeGreaterThan(0);

    setup.serverLines.push(line(1));
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(before + 1);
    expect(setup.api.backfill).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "hi");
    setup.feed.stop();
  });

  it("has the lines soon after another phone's request ends, not when its claim would run out", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    const server = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    for (let seq = 1; seq <= 30; seq += 1) setup.serverLines.push(line(seq));
    // Another Hindi phone's request has just claimed these lines; it takes
    // 2 seconds, while its claim could last a minute.
    server.otherPhone("hi", 2_000);

    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(server.answers).toHaveLength(1);
    expect(server.answers[0]).toMatchObject({ busy: true });
    expect(server.answers[0].wait).toBeGreaterThan(BACKFILL_CLAIM_S * 1000 - 100);
    await vi.advanceTimersByTimeAsync(RECHECK_MS);
    expect(hindiOf(setup)).toHaveLength(31);
    expect(hindiOf(setup).every((text) => text !== null)).toBe(true);
    // The lines came from the other phone's work: nothing paid twice.
    expect(server.answers.filter((answer) => !answer.busy)).toEqual([]);
    setup.feed.stop();
  });

  it("asks every 3 seconds while the work stays claimed, and gives up after a whole claim's time", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    setup.api.backfill.mockResolvedValue({
      lines: [],
      busy: true,
      retry_after_ms: BACKFILL_CLAIM_S * 1000,
      remaining: true,
      reason: null,
    } as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECHECK_MS - 100);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);

    // Busy answers are not rounds, so it goes on past eight of them, up to
    // a whole claim's time of waiting.
    await vi.advanceTimersByTimeAsync(BACKFILL_CLAIM_S * 1000);
    expect(setup.api.backfill).toHaveBeenCalledTimes((BACKFILL_CLAIM_S * 1000) / RECHECK_MS + 1);
    await vi.advanceTimersByTimeAsync(BACKFILL_CLAIM_S * 1000);
    expect(setup.api.backfill).toHaveBeenCalledTimes((BACKFILL_CLAIM_S * 1000) / RECHECK_MS + 1);
    setup.feed.stop();
  });

  it("counts the waiting again after an answer that was not busy", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const busy = { lines: [], busy: true, retry_after_ms: BACKFILL_CLAIM_S * 1000, remaining: true, reason: null };
    const perClaim = (BACKFILL_CLAIM_S * 1000) / RECHECK_MS;
    for (let index = 0; index < perClaim; index += 1) setup.api.backfill.mockResolvedValueOnce(busy as never);
    // One page arrives, then the next page is claimed by another phone.
    setup.api.backfill.mockResolvedValueOnce(moreLeft as never);
    setup.api.backfill.mockResolvedValue(busy as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(3 * BACKFILL_CLAIM_S * 1000);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2 * perClaim + 2);
    setup.feed.stop();
  });

  it("makes eight paid requests in a run at most, even when the server always says more remain", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    // Each answer takes a moment, as a real request does.
    setup.api.backfill.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(moreLeft), 200)) as never,
    );
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(setup.api.backfill).toHaveBeenCalledTimes(8);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(setup.api.backfill).toHaveBeenCalledTimes(8);
    setup.feed.stop();
  });

  it("waits half a second at least, even when the claim is about to end", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    setup.api.backfill.mockResolvedValueOnce({
      lines: [],
      busy: true,
      retry_after_ms: 1,
      remaining: true,
      reason: null,
    } as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(400);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);
    setup.feed.stop();
  });

  it("sends nothing more once stopped, even when the server said more remain", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0), line(1)], serverLines: [line(0), line(1)] });
    const send = heldAnswer(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    setup.api.linesAfter.mockClear();
    setup.feed.stop();
    send({ lines: [line(0, { hi: "शून्य" })], busy: false, remaining: true, reason: null });
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.api.linesAfter).not.toHaveBeenCalled();
  });
});

// A host's request takes its languages from the phones the server knows
// when it begins. Lines of a request that was going when a phone joined,
// picked a language or came back arrive without that phone's language.
describe("Majlis room feed, the catching up note", () => {
  it("shows the note while the one run goes, and hides it when the run ends", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    const send = heldAnswer(setup);
    setup.serverLines.push(line(1), line(2));

    // The page comes back to the front, then its live connection comes back.
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().catchingUp).toBe(true);
    setup.handlers().onStatus("down");
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    expect(setup.latest().catchingUp).toBe(true);

    send({ lines: [line(1, { hi: "एक" }), line(2, { hi: "दो" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    expect(setup.latest().catchingUp).toBe(false);
    setup.feed.stop();
  });

  it("leaves the note to the run of a newly picked language", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const sendHindi = heldAnswer(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().catchingUp).toBe(true);

    const sendUrdu = heldAnswer(setup);
    const changed = setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(10);
    // The Hindi run stops while the Urdu one goes on: the note stays.
    sendHindi({ lines: [], busy: false, remaining: true, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().catchingUp).toBe(true);

    sendUrdu({ lines: [line(0, { ur: "صفر" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    await changed;
    expect(setup.latest().catchingUp).toBe(false);
    setup.feed.stop();
  });

  it("shows the note again when the reader picks its language back while its run goes", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const send = heldAnswer(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().catchingUp).toBe(true);

    await setup.feed.setLang("ar");
    expect(setup.latest().catchingUp).toBe(false);
    await setup.feed.setLang("hi");
    expect(setup.latest().catchingUp).toBe(true);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    send({ lines: [line(0, { hi: "शून्य" })], busy: false, remaining: false, reason: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य"]);
    expect(setup.latest().catchingUp).toBe(false);
    setup.feed.stop();
  });
});

// A host's request takes its languages from the phones the server knows
// when it begins. Lines of a request that was going when a phone joined,
// picked a language or came back arrive without that phone's language.
describe("Majlis room feed, lines on their way when the phone joined", () => {
  const hindiOf = (setup: ReturnType<typeof feedSetup>) => setup.latest().lines.map((item) => item.tr.hi ?? null);
  const failed = { lines: [], busy: false, remaining: false, reason: "failed" };
  // The host's line that was being translated when the phone joined.
  const lateLine = (setup: ReturnType<typeof feedSetup>, seq: number, tr: Record<string, string> = {}) => {
    setup.serverLines.push(line(seq, tr));
    setup.handlers().onLines({ v: 1, lines: [line(seq, tr)], phones: 2 });
  };

  it("gets a line stored after it joined in its language, with one paid request", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    const server = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.answers).toEqual([]);

    lateLine(setup, 1);
    expect(hindiOf(setup)).toEqual(["शून्य", null]);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(hindiOf(setup)).toEqual(["शून्य", "hi 1"]);
    expect(server.answers).toEqual([{ lang: "hi", busy: false, seqs: [1] }]);
    setup.feed.stop();
  });

  it("gets such a line that came by poll, on a phone with no live connection, with one paid request", async () => {
    const setup = feedSetup({
      lang: "hi",
      offline: true,
      lines: [line(0, { hi: "शून्य" })],
      serverLines: [line(0, { hi: "शून्य" })],
    });
    const server = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.answers).toEqual([]);

    // Stored without Hindi; this phone only hears of it by polling.
    setup.serverLines.push(line(1));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(hindiOf(setup)).toEqual(["शून्य", "hi 1"]);
    expect(server.answers).toEqual([{ lang: "hi", busy: false, seqs: [1] }]);
    setup.feed.stop();
  });

  it("runs once more when such a line comes while a catch up is going", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    const server = serveEarlierLines(setup, 2_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(500);
    // The run for the earlier lines took them before line 1 was stored.
    lateLine(setup, 1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(hindiOf(setup)).toEqual(["hi 0", "hi 1"]);
    expect(server.answers).toEqual([
      { lang: "hi", busy: false, seqs: [0] },
      { lang: "hi", busy: false, seqs: [1] },
    ]);
    setup.feed.stop();
  });

  it("asks twice at most when the translator keeps failing, however many lines come without the language", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.api.backfill.mockResolvedValue(failed as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    for (let seq = 1; seq <= 15; seq += 1) {
      await vi.advanceTimersByTimeAsync(3_000);
      lateLine(setup, seq);
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);
    setup.feed.stop();
  });

  it("gives a newly picked language its own two asks, even within the first minute", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.api.backfill.mockResolvedValue(failed as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    for (let seq = 1; seq <= 3; seq += 1) {
      await vi.advanceTimersByTimeAsync(2_000);
      lateLine(setup, seq);
    }
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(2);

    // Urdu: one ask for the earlier lines, then up to two for late lines.
    await setup.feed.setLang("ur");
    expect(setup.api.backfill).toHaveBeenCalledTimes(3);
    for (let seq = 4; seq <= 6; seq += 1) {
      await vi.advanceTimersByTimeAsync(2_000);
      lateLine(setup, seq);
    }
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(5);
    expect(setup.api.backfill).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "ur");
    setup.feed.stop();
  });

  it.each([
    [59_000, 1],
    [61_000, 0],
  ])("for a line that arrives %i ms after it joined, asks %i times", async (after, asks) => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(after);
    lateLine(setup, 1);
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(asks);
    setup.feed.stop();
  });

  it("gets such a line after picking a language no phone read", async () => {
    const setup = feedSetup({
      lang: "en",
      lines: [line(0, { en: "Zero", ur: "صفر" })],
      serverLines: [line(0, { en: "Zero", ur: "صفر" })],
    });
    const server = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    // Long after it joined: only the new language's minute counts.
    await vi.advanceTimersByTimeAsync(LATE_LINES_MS + 10);
    await setup.feed.setLang("ur");
    expect(server.answers).toEqual([]);

    lateLine(setup, 1, { en: "One" });
    await vi.advanceTimersByTimeAsync(1_100);
    expect(setup.latest().lines.map((item) => item.tr.ur)).toEqual(["صفر", "ur 1"]);
    expect(server.answers).toEqual([{ lang: "ur", busy: false, seqs: [1] }]);
    setup.feed.stop();
  });

  it("gets such a line after coming back", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0, { hi: "शून्य" })], serverLines: [line(0, { hi: "शून्य" })] });
    const server = serveEarlierLines(setup, 1_000);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(LATE_LINES_MS + 10);
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "hi");
    expect(server.answers).toEqual([]);

    lateLine(setup, 1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(hindiOf(setup)).toEqual(["शून्य", "hi 1"]);
    expect(server.answers).toEqual([{ lang: "hi", busy: false, seqs: [1] }]);
    setup.feed.stop();
  });

  it("asks nothing for the big screen or a phone reading Arabic only", async () => {
    const stage = feedSetup({ lang: "en", readerId: null, lines: [line(0)], serverLines: [line(0)] });
    const arabic = feedSetup({ lang: "ar", lines: [line(0)], serverLines: [line(0)] });
    for (const setup of [stage, arabic]) {
      setup.feed.start();
      setup.handlers().onStatus("live");
      await vi.advanceTimersByTimeAsync(1_000);
      lateLine(setup, 1);
      await vi.advanceTimersByTimeAsync(10);
      expect(setup.api.backfill).not.toHaveBeenCalled();
      setup.feed.stop();
    }
  });
});

describe("Majlis room feed, smaller cases", () => {
  it("does not ask for lines when saying it is reading again failed", async () => {
    const setup = feedSetup({ lang: "hi", lines: [line(0)], serverLines: [line(0)] });
    setup.api.backfill.mockResolvedValue({ lines: [], busy: false, remaining: false, reason: "budget" } as never);
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);

    setup.api.touch.mockRejectedValueOnce(new MajlisApiError("down", 0, "network"));
    setup.feed.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);
    expect(setup.api.backfill).toHaveBeenCalledTimes(1);
    setup.feed.stop();
  });

  it("drops a room answer that comes after it stopped", async () => {
    const setup = feedSetup();
    let answer: (value: RoomResponse) => void = () => {};
    setup.api.room.mockImplementationOnce(
      () => new Promise<RoomResponse>((resolve) => {
        answer = resolve;
      }),
    );
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);
    setup.feed.stop();
    const states = setup.states.length;
    answer({ room: roomInfo(), questions: [question("q1")], realtime: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.states.length).toBe(states);
    expect(setup.feed.state().questions).toEqual([]);
  });

  it("spreads question checks, so a hall of phones does not ask at once", async () => {
    const setup = feedSetup({ offline: true, random: () => 0.999 });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.room).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS + 100);
    expect(setup.api.room).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(QUESTION_POLL_MS * 0.25);
    expect(setup.api.room).toHaveBeenCalledTimes(2);
    setup.feed.stop();
  });
});

// The server answers each membership update only when the test says so.
function heldTouches(setup: ReturnType<typeof feedSetup>) {
  const answers: (() => void)[] = [];
  setup.api.touch.mockImplementation(
    () => new Promise((resolve) => answers.push(() => resolve({ room: roomInfo() }))),
  );
  return answers;
}

describe("Majlis room feed, membership updates in order", () => {
  it("sends a second language change only after the first was answered", async () => {
    const setup = feedSetup({ lang: "en" });
    const answers = heldTouches(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);

    void setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(0);
    void setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "hi");

    answers[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.touch).toHaveBeenCalledTimes(2);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "ur");
    answers[1]();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest().lang).toBe("ur");
    setup.feed.stop();
  });

  it("sends the language the phone reads when the update goes, not when it was asked for", async () => {
    const setup = feedSetup({ lang: "en" });
    const answers = heldTouches(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);

    void setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(0);
    void setup.feed.setLang("ur");
    void setup.feed.setLang("en");
    await vi.advanceTimersByTimeAsync(0);
    answers[0]();
    await vi.advanceTimersByTimeAsync(0);
    answers[1]();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.touch.mock.calls.map((call) => (call as unknown[])[2])).toEqual(["hi", "en", "en"]);
    answers[2]();
    await vi.advanceTimersByTimeAsync(0);
    setup.feed.stop();
  });

  it("holds the heartbeat while a language change is on its way", async () => {
    const setup = feedSetup({ lang: "en" });
    const answers = heldTouches(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(READER_HEARTBEAT_MS - 100);

    void setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(200);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);

    answers[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.api.touch).toHaveBeenCalledTimes(2);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "hi");
    answers[1]();
    await vi.advanceTimersByTimeAsync(0);
    setup.feed.stop();
  });

  it("stops waiting for an update with no answer after a while", async () => {
    const setup = feedSetup({ lang: "en" });
    heldTouches(setup);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);

    void setup.feed.setLang("hi");
    await vi.advanceTimersByTimeAsync(0);
    void setup.feed.setLang("ur");
    await vi.advanceTimersByTimeAsync(TOUCH_WAIT_MS - 1);
    expect(setup.api.touch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(setup.api.touch).toHaveBeenCalledTimes(2);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "ur");
    setup.feed.stop();
  });

  it("goes on after an update that failed", async () => {
    const setup = feedSetup({ lang: "en" });
    setup.api.touch.mockRejectedValueOnce(new MajlisApiError("down", 0, "network"));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(0);

    await setup.feed.setLang("hi");
    await setup.feed.setLang("ur");
    expect(setup.api.touch).toHaveBeenCalledTimes(2);
    expect(setup.api.touch).toHaveBeenLastCalledWith(ROOM_ID, READER_ID, "ur");
    setup.feed.stop();
  });
});

describe("Majlis host sender", () => {
  it("numbers lines, sends them in order and waits the gap the server asks for", async () => {
    const setup = senderSetup(7);
    expect(setup.sender.push({ ar: "أول" })).toEqual([7]);
    await vi.advanceTimersByTimeAsync(0);
    setup.sender.push({ ar: "ثاني" });
    setup.sender.push({ ar: "ثالث" });
    await vi.advanceTimersByTimeAsync(100);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    expect(setup.api.sendLines.mock.calls[1][2].map((item: { seq: number }) => item.seq)).toEqual([8, 9]);
    expect(setup.latest()).toMatchObject({ nextSeq: 10, waiting: 0, sent: 3 });
  });

  it("sends the same seq numbers again after a failure, until the server takes them", async () => {
    const setup = senderSetup();
    setup.api.sendLines
      .mockRejectedValueOnce(new MajlisApiError("down", 0, "network"))
      .mockRejectedValueOnce(new MajlisApiError("wait", 429, "too_soon", 250));
    setup.sender.push({ ar: "أول", src: "clip", start: 1, end: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest().retrying).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(300);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(3);
    for (const call of setup.api.sendLines.mock.calls) {
      expect(call[2]).toEqual([{ seq: 0, ar: "أول", src: "clip", start: 1, end: 2 }]);
    }
    expect(setup.latest()).toMatchObject({ sent: 1, waiting: 0, retrying: false });
  });

  it("stops for good when the room has ended", async () => {
    const setup = senderSetup();
    setup.api.sendLines.mockRejectedValueOnce(new MajlisApiError("ended", 409, "ended"));
    setup.sender.push({ ar: "أول" });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest().stopped).toEqual({ code: "ended", message: "ended" });
    expect(setup.sender.push({ ar: "ثاني" })).toEqual([]);
  });

  it("sends at most five lines in one request", async () => {
    const setup = senderSetup();
    setup.api.sendLines.mockImplementationOnce(async (_r, _t, lines) => sent(lines, 0));
    for (let i = 0; i < 7; i += 1) setup.sender.push({ ar: `سطر ${i}` });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(50);
    expect(setup.api.sendLines.mock.calls[0][2]).toHaveLength(1);
    expect(setup.api.sendLines.mock.calls[1][2]).toHaveLength(5);
  });

  it("splits text longer than the server takes at a space", () => {
    const words = Array.from({ length: 400 }, (_, i) => `كلمة${i}`).join(" ");
    const parts = splitLongText(words, 1000);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => [...part].length <= 1000)).toBe(true);
    expect(parts.join(" ")).toBe(words);
  });
});

describe("Majlis live connection", () => {
  it("asks for the room's private channel and is live only once subscribed", async () => {
    const statuses: string[] = [];
    const connection = connectRoom(
      { url: "https://ref.supabase.co", key: "sb_publishable_x" },
      "majlis-abc",
      { onLines: () => {}, onStatus: (status) => statuses.push(status) },
    );
    const channel = realtimeChannels.at(-1)!;
    expect(channel.topic).toBe("majlis-abc");
    expect(channel.options).toEqual({ config: { private: true } });
    channel.status("CHANNEL_ERROR");
    channel.status("TIMED_OUT");
    channel.status("CLOSED");
    channel.status("SUBSCRIBED");
    expect(statuses).toEqual(["connecting", "down", "down", "down", "live"]);
    await connection.close();
  });
});

describe("Majlis room feed, reconnecting and reading", () => {
  it("waits twice as long each time the connection stays down, at most a minute, and 10 seconds again once it was live", async () => {
    const setup = feedSetup();
    setup.feed.start();
    expect(setup.connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS + 10);
    expect(setup.connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2 * RECONNECT_FIRST_MS);
    expect(setup.connect).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4 * RECONNECT_FIRST_MS - 100);
    expect(setup.connect).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(100);
    expect(setup.connect).toHaveBeenCalledTimes(4);
    // Capped at a minute.
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    expect(setup.connect).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    expect(setup.connect).toHaveBeenCalledTimes(6);

    setup.handlers().onStatus("live");
    setup.handlers().onStatus("down");
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS + 10);
    expect(setup.connect).toHaveBeenCalledTimes(7);
  });

  it("spreads reconnections out, so a hall of phones does not reconnect at once", async () => {
    const setup = feedSetup({ random: () => 0.999 });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS + 10);
    expect(setup.connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_MS * 0.2);
    expect(setup.connect).toHaveBeenCalledTimes(2);
  });

  it("says it is still reading every minute, and a big screen never does", async () => {
    const phone = feedSetup();
    phone.feed.start();
    await vi.advanceTimersByTimeAsync(READER_HEARTBEAT_MS * 3 + 10);
    expect(phone.api.touch).toHaveBeenCalledTimes(3);
    phone.feed.stop();

    const stage = feedSetup({ readerId: null });
    stage.feed.start();
    await vi.advanceTimersByTimeAsync(READER_HEARTBEAT_MS * 3 + 10);
    expect(stage.api.touch).not.toHaveBeenCalled();
    stage.feed.stop();
  });
});

describe("Majlis room feed, polling", () => {
  it("moves past seq numbers the server never stored", async () => {
    const setup = feedSetup({ offline: true, serverLines: [line(0), line(2)] });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.linesAfter).toHaveBeenLastCalledWith(ROOM_ID, -1, PAGE_LINES);
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS);
    expect(setup.api.linesAfter).toHaveBeenLastCalledWith(ROOM_ID, 2, PAGE_LINES);
    setup.feed.stop();
  });

  it("asks again at once while the server has a full page more", async () => {
    const many = Array.from({ length: PAGE_LINES + 20 }, (_, seq) => line(seq, { en: `Line ${seq}` }));
    const setup = feedSetup({ offline: true, serverLines: many });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(2);
    expect(setup.latest().lines).toHaveLength(PAGE_LINES + 20);
    setup.feed.stop();
  });

  it("waits longer after each failed check, at most 10 seconds", async () => {
    const setup = feedSetup({ offline: true });
    setup.api.linesAfter.mockRejectedValue(new MajlisApiError("down", 0, "network"));
    setup.feed.start();
    // Checks at 0 s, then 2, 4 and 8 seconds apart, then every 10.
    let now = 0;
    const callsAt = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms - now);
      now = ms;
      return setup.api.linesAfter.mock.calls.length;
    };
    expect(await callsAt(10)).toBe(1);
    expect(await callsAt(1_990)).toBe(1);
    expect(await callsAt(2_010)).toBe(2);
    expect(await callsAt(5_990)).toBe(2);
    expect(await callsAt(6_010)).toBe(3);
    expect(await callsAt(13_990)).toBe(3);
    expect(await callsAt(14_010)).toBe(4);
    expect(await callsAt(23_990)).toBe(4);
    expect(await callsAt(24_010)).toBe(5);
    expect(await callsAt(34_010)).toBe(6);
    setup.feed.stop();
  });

  it("waits as long as the server asks after too many checks, up to 30 seconds", async () => {
    const setup = feedSetup({ offline: true });
    setup.api.linesAfter
      .mockRejectedValueOnce(new MajlisApiError("slow down", 429, "rate_limited", 15_000))
      .mockRejectedValueOnce(new MajlisApiError("slow down", 429, "rate_limited", 120_000));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(14_990);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_980);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(3);
    setup.feed.stop();
  });

  it("stops checking and says the room is gone when the server no longer has it", async () => {
    const setup = feedSetup({ offline: true });
    setup.api.linesAfter.mockRejectedValue(new MajlisApiError("gone", 404, "room_not_found"));
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.latest().roomStatus).toBe("deleted");
    await vi.advanceTimersByTimeAsync(SAFETY_POLL_MS * 3);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(1);
  });

  it("keeps asking for earlier lines while the server says more remain", async () => {
    const setup = feedSetup({ offline: true, lines: [line(0), line(1), line(2)], lang: "hi" });
    setup.api.backfill
      .mockResolvedValueOnce({ lines: [line(0, { hi: "शून्य" })], busy: false, remaining: true, reason: null } as never)
      .mockResolvedValueOnce({ lines: [line(1, { hi: "एक" })], busy: false, remaining: true, reason: null } as never)
      .mockResolvedValueOnce({ lines: [line(2, { hi: "दो" })], busy: false, remaining: false, reason: null } as never);
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.backfill).toHaveBeenCalledTimes(3);
    expect(setup.latest().lines.map((item) => item.tr.hi)).toEqual(["शून्य", "एक", "दो"]);
    setup.feed.stop();
  });

  it("spreads checks out, so a hall of phones does not ask at once", async () => {
    const setup = feedSetup({ offline: true, random: () => 0.999 });
    setup.feed.start();
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS + 10);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(FAST_POLL_MS * 0.25);
    expect(setup.api.linesAfter).toHaveBeenCalledTimes(2);
    setup.feed.stop();
  });

  it("leaves no timer running once stopped", () => {
    const setup = feedSetup();
    setup.feed.start();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    setup.feed.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Majlis host sender, when a send fails", () => {
  it("keeps trying after a server error or a lost connection, waiting longer each time", async () => {
    const setup = senderSetup();
    setup.api.sendLines
      .mockRejectedValueOnce(new MajlisApiError("busy", 503, "majlis_unavailable"))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockRejectedValueOnce(new MajlisApiError("broken", 500, "server_error"));
    setup.sender.push({ ar: "أول" });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest()).toMatchObject({ retrying: true, stopped: null });
    // One second after the first failure, two after the second, four after the third.
    await vi.advanceTimersByTimeAsync(990);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_980);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(3_960);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(40);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(4);
    expect(setup.latest()).toMatchObject({ sent: 1, waiting: 0, retrying: false, stopped: null });
  });

  it("drops lines the server can never take, and goes on with the next ones", async () => {
    const setup = senderSetup();
    setup.api.sendLines.mockRejectedValueOnce(new MajlisApiError("bad", 400, "invalid_request"));
    setup.sender.push({ ar: "أول" });
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.latest().stopped).toBeNull();
    setup.sender.push({ ar: "ثاني" });
    await vi.advanceTimersByTimeAsync(10);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    expect(setup.api.sendLines.mock.calls[1][2]).toMatchObject([{ ar: "ثاني" }]);
  });

  it("counts the gap from when the answer came back, even when translating took long", async () => {
    const setup = senderSetup();
    setup.api.sendLines.mockImplementationOnce(async (_room, _token, lines) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      return sent(lines, 400);
    });
    setup.sender.push({ ar: "أول" });
    await vi.advanceTimersByTimeAsync(100);
    setup.sender.push({ ar: "ثاني" });
    // The first answer comes back at 3 seconds, after its broadcast, so the
    // next send waits the gap and the margin from then: 3000 + 400 + 25 ms.
    await vi.advanceTimersByTimeAsync(3_324);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    expect(setup.api.sendLines.mock.calls[1][2].map((item: { seq: number }) => item.seq)).toEqual([1]);
  });

  it("waits the time a too soon answer gives, then sends again", async () => {
    const setup = senderSetup();
    setup.api.sendLines.mockRejectedValueOnce(new MajlisApiError("wait", 429, "too_soon", 700));
    setup.sender.push({ ar: "أول" });
    await vi.advanceTimersByTimeAsync(699);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(setup.api.sendLines).toHaveBeenCalledTimes(2);
    expect(setup.api.sendLines.mock.calls[1][2].map((item: { seq: number }) => item.seq)).toEqual([0]);
    expect(setup.latest()).toMatchObject({ sent: 1, waiting: 0, retrying: false });
  });
});
