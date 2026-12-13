// @vitest-environment node
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMajlisApi } from "@/lib/majlis/client";
import { RoomFeed, type ArrivalSource } from "@/lib/majlis/feed";
import { HostSender, type SenderState } from "@/lib/majlis/hostSender";
import { connectRoom, type LiveStatus } from "@/lib/majlis/realtime";

// The Majlis load test: one host and many simulated phones in one room.
// Skipped unless MAJLIS_LOAD_BASE_URL names a running web app. Run it only
// against a local stack (apps/web/lib/majlis/tools) or with Parth's yes
// against the live project, never in CI. lib/majlis/README.md has the steps.
//
//   MAJLIS_LOAD_BASE_URL   the web app, such as http://127.0.0.1:3000
//   MAJLIS_LOAD_PHONES     phones, default 100
//   MAJLIS_LOAD_LINES      lines the host sends, default 30
//   MAJLIS_LOAD_GAP_MS     time between finished lines, default 2500
//   MAJLIS_LOAD_LANGS      languages the phones pick in turn, default ar,en,hi,ur
//   MAJLIS_LOAD_POLL_ONLY  set to 1 to leave the live connection off, so
//                          every line arrives by polling
//   MAJLIS_LOAD_STAGE_LANGS  languages translated for the stage, default en;
//                          empty for a room with no translation at all
//   MAJLIS_LOAD_REPORT     optional path for the JSON report

const BASE = process.env.MAJLIS_LOAD_BASE_URL;
const PHONES = Number(process.env.MAJLIS_LOAD_PHONES ?? 100);
const LINES = Number(process.env.MAJLIS_LOAD_LINES ?? 30);
const GAP_MS = Number(process.env.MAJLIS_LOAD_GAP_MS ?? 2500);
const LANGS = (process.env.MAJLIS_LOAD_LANGS ?? "ar,en,hi,ur").split(",");
const POLL_ONLY = process.env.MAJLIS_LOAD_POLL_ONLY === "1";
const STAGE_LANGS = (process.env.MAJLIS_LOAD_STAGE_LANGS ?? "en").split(",").filter(Boolean);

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

describe.skipIf(!BASE)("Majlis load test", () => {
  it(
    `delivers every line to ${PHONES} phones`,
    async () => {
      const api = createMajlisApi({ baseUrl: BASE });
      const created = await api.createRoom({ title: "Load test", stage_langs: STAGE_LANGS });
      const roomId = created.room.id;
      const code = created.room.code as string;
      const realtime = POLL_ONLY ? null : created.realtime;

      type Phone = {
        lang: string;
        feed: RoomFeed;
        live: LiveStatus;
        arrivals: Map<number, { at: number; source: ArrivalSource }>;
      };
      const phones: Phone[] = [];
      const joinStarted = performance.now();
      for (let i = 0; i < PHONES; i += 1) {
        const lang = LANGS[i % LANGS.length];
        const joined = await api.join({ code, lang });
        const phone: Phone = { lang, feed: null as unknown as RoomFeed, live: "connecting", arrivals: new Map() };
        phone.feed = new RoomFeed({
          api,
          roomId,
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
        phone.feed.start();
        phones.push(phone);
      }
      const joinSeconds = (performance.now() - joinStarted) / 1000;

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

      const pushedAt = new Map<number, number>();
      const answeredAt = new Map<number, number>();
      let senderState: SenderState | null = null;
      const sender = new HostSender({
        api,
        roomId,
        token: created.host_token,
        nextSeq: 0,
        onChange: (state) => {
          senderState = state;
          for (const line of state.last?.lines ?? []) {
            if (!answeredAt.has(line.seq)) answeredAt.set(line.seq, performance.now());
          }
        },
      });
      for (let i = 0; i < LINES; i += 1) {
        const [seq] = sender.push({ ar: SENTENCES[i % SENTENCES.length], src: "mic" });
        pushedAt.set(seq, performance.now());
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
      sender.close();
      clearInterval(watch);

      const delays: number[] = [];
      const serverMs: number[] = [];
      let viaLive = 0;
      let viaPoll = 0;
      let missing = 0;
      for (const [seq, pushed] of pushedAt) {
        const answered = answeredAt.get(seq);
        if (answered !== undefined) serverMs.push(answered - pushed);
        for (const phone of phones) {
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
      delays.sort((a, b) => a - b);
      serverMs.sort((a, b) => a - b);
      const lastLines = phones[0]?.feed.state().lines ?? [];
      const translatedLines = lastLines.filter((line) => Object.keys(line.tr).length > 0).length;

      const report = {
        phones: PHONES,
        lines: LINES,
        line_gap_ms: GAP_MS,
        langs: LANGS,
        stage_langs: STAGE_LANGS,
        join_seconds: Math.round(joinSeconds * 10) / 10,
        poll_only: POLL_ONLY,
        live_at_start: liveAtStart,
        fewest_live_during_run: liveDuring.length > 0 ? Math.min(...liveDuring) : liveAtStart,
        live_at_end: liveAtEnd,
        deliveries_expected: PHONES * LINES,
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
        sender: senderState,
      };
      console.log(JSON.stringify(report, null, 2));
      if (process.env.MAJLIS_LOAD_REPORT) {
        writeFileSync(process.env.MAJLIS_LOAD_REPORT, JSON.stringify(report, null, 2));
      }

      for (const phone of phones) phone.feed.stop();
      await api.hostAction(roomId, created.host_token, "delete");
      expect(missing).toBe(0);
    },
    20 * 60_000,
  );
});
