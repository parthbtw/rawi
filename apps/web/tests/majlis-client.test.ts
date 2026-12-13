import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMajlisApi, MajlisApiError } from "@/lib/majlis/client";
import {
  FAST_POLL_MS,
  RECONNECT_FIRST_MS,
  RoomFeed,
  SAFETY_POLL_MS,
  type FeedState,
} from "@/lib/majlis/feed";
import { HostSender, splitLongText, type SenderState } from "@/lib/majlis/hostSender";
import { READER_HEARTBEAT_MS } from "@/lib/majlis/limits";
import {
  isLinesEvent,
  isQuestionEvent,
  isStateEvent,
  realtimeEndpoint,
  type RoomHandlers,
} from "@/lib/majlis/realtime";
import type { LinesAfterResponse, MajlisLine, SendLinesResponse } from "@/lib/majlis/types";

const ROOM_ID = "0b6f8f0e-8a8e-4d0c-9d43-1f0a2b3c4d5e";
const READER_ID = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function line(seq: number, tr: Record<string, string> = {}): MajlisLine {
  return { seq, ar: `سطر ${seq}`, tr, terms: [], src: "mic", start: null, end: null };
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

function feedSetup(options: { lines?: MajlisLine[]; lang?: string; serverLines?: MajlisLine[] } = {}) {
  const serverLines = options.serverLines ?? [];
  const api = {
    linesAfter: vi.fn(async (_room: string, after: number): Promise<LinesAfterResponse> => ({
      room: { status: "open", line_count: serverLines.length, phones: 4 },
      lines: serverLines.filter((item) => item.seq > after),
    })),
    touch: vi.fn(async () => ({
      room: {
        id: ROOM_ID,
        code: "123456",
        topic: "majlis-x",
        title: null,
        status: "open" as const,
        created_at: "",
        expires_at: null,
        saved: false,
        line_count: 0,
        phones: 5,
        langs: [],
      },
    })),
    backfill: vi.fn(async () => ({ lines: [], busy: false, remaining: false, reason: null })),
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
    readerId: READER_ID,
    lang: options.lang ?? "en",
    lines: options.lines ?? [],
    connect,
    onChange: (state) => states.push(state),
    onArrival: (seq, source) => arrivals.push([seq, source]),
    random: () => 0,
  });
  return {
    feed,
    api,
    close,
    connect,
    states,
    arrivals,
    serverLines,
    handlers: () => handlers as unknown as RoomHandlers,
    latest: () => states.at(-1) as FeedState,
  };
}

describe("Majlis room feed", () => {
  it("shows live lines and fetches a line the live connection skipped", async () => {
    const setup = feedSetup({ lines: [line(0)], serverLines: [line(0)] });
    setup.feed.start();
    setup.handlers().onStatus("live");
    await vi.advanceTimersByTimeAsync(0);
    setup.api.linesAfter.mockClear();

    // Line 1 never arrived live; line 2 did.
    setup.serverLines.push(line(1), line(2));
    setup.handlers().onLines({ v: 1, lines: [line(2)], phones: 7 });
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
