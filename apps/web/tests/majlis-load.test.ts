// @vitest-environment node
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMajlisApi } from "@/lib/majlis/client";
import { RoomFeed, type ArrivalSource } from "@/lib/majlis/feed";
import { HostSender, type SenderState } from "@/lib/majlis/hostSender";
import { connectRoom, type LiveStatus } from "@/lib/majlis/realtime";

// The Majlis load test: many simulated phones in one room, or in several
// rooms at the same time, each room with its own host.
// Skipped unless MAJLIS_LOAD_BASE_URL names a running web app. Run it only
// against a local stack (apps/web/lib/majlis/tools) or with Parth's yes
// against the live project, never in CI. lib/majlis/README.md has the steps.
//
//   MAJLIS_LOAD_BASE_URL   the web app, such as http://127.0.0.1:3000
//   MAJLIS_LOAD_PHONES     phones in each room, default 100
//   MAJLIS_LOAD_ROOMS      rooms at the same time, each with its own host,
//                          default 1
//   MAJLIS_LOAD_LINES      lines the host sends, default 30
//   MAJLIS_LOAD_GAP_MS     time between finished lines, default 2500
//   MAJLIS_LOAD_LANGS      languages the phones pick in turn, default ar,en,hi,ur
//   MAJLIS_LOAD_POLL_ONLY  set to 1 to leave the live connection off, so
//                          every line arrives by polling
//   MAJLIS_LOAD_STAGE_LANGS  languages translated for the stage, default en;
//                          empty for a room with no translation at all
//   MAJLIS_LOAD_JOIN_AT_ONCE  set to 1 to have every phone join and connect
//                          at the same moment, instead of one after another
//   MAJLIS_LOAD_REPORT     optional path for the JSON report
//
// The report also counts Realtime messages the way Supabase counts them
// against its limit: every message a phone receives or sends on its live
// connection, and every broadcast the server sends. Joining and the
// heartbeat every 25 seconds are counted apart, because Supabase's Realtime
// server does not count them as messages.

const BASE = process.env.MAJLIS_LOAD_BASE_URL;
const PHONES = Number(process.env.MAJLIS_LOAD_PHONES ?? 100);
const ROOMS = Number(process.env.MAJLIS_LOAD_ROOMS ?? 1);
const LINES = Number(process.env.MAJLIS_LOAD_LINES ?? 30);
const GAP_MS = Number(process.env.MAJLIS_LOAD_GAP_MS ?? 2500);
const LANGS = (process.env.MAJLIS_LOAD_LANGS ?? "ar,en,hi,ur").split(",");
const POLL_ONLY = process.env.MAJLIS_LOAD_POLL_ONLY === "1";
const STAGE_LANGS = (process.env.MAJLIS_LOAD_STAGE_LANGS ?? "en").split(",").filter(Boolean);
const JOIN_AT_ONCE = process.env.MAJLIS_LOAD_JOIN_AT_ONCE === "1";

const SENTENCES = [
  "العريس لبس البشت يوم عرسه.",
  "الصالونة مع العيش غدانا اليوم.",
  "الكنعد من أغلى الأسماك في السوق.",
  "في الليوان نقعد العصر ونشرب القهوة.",
  "يدي كان يسوق الهجن في الظفرة أيام الشتا.",
];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Joining, leaving and the heartbeat keep a connection going. Supabase's
// Realtime server does not count them as messages.
const UPKEEP = new Set(["phx_join", "phx_reply", "phx_leave", "phx_close", "phx_error", "heartbeat"]);

function eventOf(data: unknown): string {
  if (typeof data === "string") {
    try {
      const parsed: unknown = JSON.parse(data);
      if (Array.isArray(parsed)) return String(parsed[3]);
      if (parsed !== null && typeof parsed === "object" && "event" in parsed) {
        return String((parsed as { event: unknown }).event);
      }
    } catch {
      // Not JSON, so it is counted as text.
    }
    return "text";
  }
  // Protocol 2.0.0 sends broadcasts as binary frames that start with their
  // kind: 2 and 4 are broadcasts a client receives, 3 one it sends.
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : null;
  if (bytes !== null && bytes.length > 0 && bytes[0] >= 2 && bytes[0] <= 4) return "broadcast";
  return "binary";
}

// The most messages in any window of the given length, over every window,
// not only whole seconds or minutes of the clock.
function busiestWindow(times: number[], windowMs: number): number {
  const sorted = [...times].sort((a, b) => a - b);
  let best = 0;
  let first = 0;
  for (let last = 0; last < sorted.length; last += 1) {
    while (sorted[last] - sorted[first] >= windowMs) first += 1;
    best = Math.max(best, last - first + 1);
  }
  return best;
}

const busiestSecond = (times: number[]) => busiestWindow(times, 1_000);

// The average per second over the busiest full minute. Only a run longer
// than a minute has one.
function busiestFullMinute(times: number[], from: number, to: number): number | null {
  if (to - from < 60_000) return null;
  return Math.round((busiestWindow(times, 60_000) / 60) * 10) / 10;
}

// Supabase's Realtime server checks its limit every 5 seconds, as the
// average per second over the last 12 of those 5 second counts (one minute,
// fewer at the start). This takes the highest such average, for every way
// the 5 seconds could fall.
function busiestMinuteAverage(times: number[], from: number, to: number): number {
  const TICK_MS = 5_000;
  let best = 0;
  for (let offset = 0; offset < TICK_MS; offset += 1_000) {
    const counts: number[] = [];
    for (let tick = from + offset; tick <= to + TICK_MS; tick += TICK_MS) {
      counts.push(times.filter((at) => at >= tick - TICK_MS && at < tick).length);
      const recent = counts.slice(-12);
      best = Math.max(best, recent.reduce((sum, count) => sum + count, 0) / (recent.length * 5));
    }
  }
  return Math.round(best * 10) / 10;
}

describe.skipIf(!BASE)("Majlis load test", () => {
  it(
    `delivers every line to ${PHONES} phones in each of ${ROOMS} room(s)`,
    async () => {
      const api = createMajlisApi({ baseUrl: BASE });

      // Count every message on the phones' live connections.
      const frames: { at: number; event: string }[] = [];
      const NativeWebSocket = globalThis.WebSocket;
      class CountingWebSocket extends NativeWebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          this.addEventListener("message", (event: MessageEvent) => {
            frames.push({ at: performance.now(), event: eventOf(event.data) });
          });
        }
        send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
          frames.push({ at: performance.now(), event: eventOf(data) });
          super.send(data);
        }
      }
      globalThis.WebSocket = CountingWebSocket;
      const broadcastsSent: number[] = [];

      type Phone = {
        lang: string;
        feed: RoomFeed;
        live: LiveStatus;
        arrivals: Map<number, { at: number; source: ArrivalSource }>;
      };
      type Room = {
        id: string;
        code: string;
        hostToken: string;
        realtime: { url: string; key: string } | null;
        phones: Phone[];
        pushedAt: Map<number, number>;
        answeredAt: Map<number, number>;
        sender: HostSender | null;
        senderState: SenderState | null;
        lastAnswer: SenderState["last"];
      };
      const rooms: Room[] = [];
      for (let r = 0; r < ROOMS; r += 1) {
        const created = await api.createRoom({ title: `Load test ${r + 1}`, stage_langs: STAGE_LANGS });
        rooms.push({
          id: created.room.id,
          code: created.room.code as string,
          hostToken: created.host_token,
          realtime: POLL_ONLY ? null : created.realtime,
          phones: [],
          pushedAt: new Map(),
          answeredAt: new Map(),
          sender: null,
          senderState: null,
          lastAnswer: null,
        });
      }

      const joinPhone = async (room: Room, i: number): Promise<Phone> => {
        const lang = LANGS[i % LANGS.length];
        const joined = await api.join({ code: room.code, lang });
        const phone: Phone = { lang, feed: null as unknown as RoomFeed, live: "connecting", arrivals: new Map() };
        const realtime = room.realtime;
        phone.feed = new RoomFeed({
          api,
          roomId: room.id,
          readerId: joined.reader_id,
          lang,
          lines: joined.lines,
          connect:
            realtime === null
              ? null
              : (handlers) =>
                  connectRoom(realtime, joined.room.topic, {
                    ...handlers,
                    onStatus: (status) => {
                      phone.live = status;
                      handlers.onStatus(status);
                    },
                  }),
          onChange: () => {},
          onArrival: (seq, source) => {
            phone.arrivals.set(seq, { at: performance.now(), source });
          },
        });
        return phone;
      };
      const joinStarted = performance.now();
      if (JOIN_AT_ONCE) {
        // Every phone joins at the same moment, then all connect together.
        const joined = await Promise.all(
          rooms.flatMap((room) =>
            Array.from({ length: PHONES }, (_, i) => joinPhone(room, i).then((phone) => ({ room, phone }))),
          ),
        );
        for (const { room, phone } of joined) room.phones.push(phone);
        for (const { phone } of joined) phone.feed.start();
      } else {
        for (const room of rooms) {
          for (let i = 0; i < PHONES; i += 1) {
            const phone = await joinPhone(room, i);
            phone.feed.start();
            room.phones.push(phone);
          }
        }
      }
      const joinSeconds = (performance.now() - joinStarted) / 1000;
      const phones = rooms.flatMap((room) => room.phones);

      // Wait for the live connections.
      const liveDeadline = performance.now() + 30_000;
      while (performance.now() < liveDeadline && phones.some((phone) => phone.live !== "live")) {
        await sleep(200);
      }
      const liveAtStart = phones.filter((phone) => phone.live === "live").length;
      const liveDuring: number[] = [];
      const watch = setInterval(() => {
        liveDuring.push(phones.filter((phone) => phone.live === "live").length);
      }, 1000);

      for (const room of rooms) {
        room.sender = new HostSender({
          api,
          roomId: room.id,
          token: room.hostToken,
          nextSeq: 0,
          onChange: (state) => {
            room.senderState = state;
            // Each answer stands for one broadcast the server sent.
            if (state.last !== null && state.last !== room.lastAnswer) {
              room.lastAnswer = state.last;
              if (state.last.delivered) broadcastsSent.push(performance.now());
            }
            for (const line of state.last?.lines ?? []) {
              if (!room.answeredAt.has(line.seq)) room.answeredAt.set(line.seq, performance.now());
            }
          },
        });
      }
      for (let i = 0; i < LINES; i += 1) {
        for (const room of rooms) {
          const [seq] = (room.sender as HostSender).push({ ar: SENTENCES[i % SENTENCES.length], src: "mic" });
          room.pushedAt.set(seq, performance.now());
        }
        await sleep(GAP_MS);
      }
      // Let the last lines arrive, by live message or by polling.
      const settleDeadline = performance.now() + 30_000;
      while (
        performance.now() < settleDeadline &&
        phones.some((phone) => phone.arrivals.size < LINES)
      ) {
        await sleep(250);
      }
      const liveAtEnd = phones.filter((phone) => phone.live === "live").length;
      for (const room of rooms) room.sender?.close();
      clearInterval(watch);

      const delays: number[] = [];
      const serverMs: number[] = [];
      let viaLive = 0;
      let viaPoll = 0;
      let missing = 0;
      for (const room of rooms) {
        for (const [seq, pushed] of room.pushedAt) {
          const answered = room.answeredAt.get(seq);
          if (answered !== undefined) serverMs.push(answered - pushed);
          for (const phone of room.phones) {
            const arrival = phone.arrivals.get(seq);
            if (arrival === undefined) {
              missing += 1;
              continue;
            }
            delays.push(arrival.at - pushed);
            if (arrival.source === "live") viaLive += 1;
            else viaPoll += 1;
          }
        }
      }
      delays.sort((a, b) => a - b);
      serverMs.sort((a, b) => a - b);
      const lastLines = phones[0]?.feed.state().lines ?? [];
      const translatedLines = lastLines.filter((line) => Object.keys(line.tr).length > 0).length;

      const counted = [
        ...frames.filter((frame) => !UPKEEP.has(frame.event)).map((frame) => frame.at),
        ...broadcastsSent,
      ];
      const everything = [...frames.map((frame) => frame.at), ...broadcastsSent];
      const firstAt = Math.min(...everything);
      const lastAt = Math.max(...everything);
      const byEvent: Record<string, number> = { "broadcast sent by the server": broadcastsSent.length };
      for (const frame of frames) byEvent[frame.event] = (byEvent[frame.event] ?? 0) + 1;
      const messages = {
        counted_by_supabase: {
          total: counted.length,
          busiest_second: busiestSecond(counted),
          busiest_minute_average_per_s: busiestMinuteAverage(counted, firstAt, lastAt),
          busiest_full_minute_per_s: busiestFullMinute(counted, firstAt, lastAt),
        },
        with_joining_and_heartbeats: {
          total: everything.length,
          busiest_second: busiestSecond(everything),
          busiest_minute_average_per_s: busiestMinuteAverage(everything, firstAt, lastAt),
          busiest_full_minute_per_s: busiestFullMinute(everything, firstAt, lastAt),
        },
        by_event: byEvent,
      };

      const report = {
        rooms: ROOMS,
        phones_per_room: PHONES,
        lines: LINES,
        line_gap_ms: GAP_MS,
        langs: LANGS,
        stage_langs: STAGE_LANGS,
        join_at_once: JOIN_AT_ONCE,
        join_seconds: Math.round(joinSeconds * 10) / 10,
        poll_only: POLL_ONLY,
        live_at_start: liveAtStart,
        fewest_live_during_run: liveDuring.length > 0 ? Math.min(...liveDuring) : liveAtStart,
        live_at_end: liveAtEnd,
        deliveries_expected: ROOMS * PHONES * LINES,
        deliveries_live: viaLive,
        deliveries_by_polling: viaPoll,
        deliveries_missing: missing,
        delay_ms: {
          p50: Math.round(percentile(delays, 50)),
          p90: Math.round(percentile(delays, 90)),
          p99: Math.round(percentile(delays, 99)),
          max: Math.round(delays.at(-1) ?? Number.NaN),
        },
        host_send_ms: {
          p50: Math.round(percentile(serverMs, 50)),
          p90: Math.round(percentile(serverMs, 90)),
          max: Math.round(serverMs.at(-1) ?? Number.NaN),
        },
        lines_with_translations_on_phone_1: translatedLines,
        messages,
        senders: rooms.map((room) => room.senderState),
      };
      console.log(JSON.stringify(report, null, 2));
      if (process.env.MAJLIS_LOAD_REPORT) {
        writeFileSync(process.env.MAJLIS_LOAD_REPORT, JSON.stringify(report, null, 2));
      }

      for (const phone of phones) phone.feed.stop();
      globalThis.WebSocket = NativeWebSocket;
      for (const room of rooms) await api.hostAction(room.id, room.hostToken, "delete");
      expect(missing).toBe(0);
      // Supabase's free plan allows 100 messages a second for the whole
      // project, as its server measures them (see busiestMinuteAverage).
      expect(messages.counted_by_supabase.busiest_minute_average_per_s).toBeLessThan(100);
    },
    20 * 60_000,
  );
});
