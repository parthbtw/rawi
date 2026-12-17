import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type {
  HostViewResponse,
  JoinResponse,
  LinesAfterResponse,
  MajlisHostRoom,
  MajlisLine,
  RoomResponse,
  SendLinesResponse,
} from "../lib/majlis/types";
import { build, type Part } from "../tests/live/audio";
import { encodeWav } from "./wav";

// The Majlis reader and host pages after a long gathering. The test build
// has no Supabase, so the Majlis server is answered here, in the browser.
// The host's microphone goes to the stub speech service, as in Listen.

const ROOM_ID = "00000000-0000-4000-8000-0000000000e2";
const CODE = "123456";
const LINES: MajlisLine[] = Array.from({ length: 60 }, (_, index) => ({
  seq: index,
  ar: `هذا السطر رقم ${index + 1} من الكلام في المجلس، عن البحر والنخل والقوافل.`,
  tr: { en: `Line ${index + 1} of the talk in the Majlis, about the sea, the palms and the caravans.` },
  terms: [],
  src: "mic",
  start: index * 4,
  end: index * 4 + 3.5,
}));
const CREATED = new Date().toISOString();
const EXPIRES = new Date(Date.now() + 86_400_000).toISOString();
const ROOM: MajlisHostRoom = {
  id: ROOM_ID,
  code: CODE,
  topic: `majlis-${ROOM_ID}`,
  title: "Evening Majlis",
  status: "open",
  created_at: CREATED,
  expires_at: EXPIRES,
  saved: false,
  line_count: LINES.length,
  phones: 1,
  langs: ["en"],
  code_expires_at: EXPIRES,
  cap_micro_usd: 500_000,
  spent_micro_usd: 0,
  question_count: 0,
};

const RATE = 48_000;
const SPEECH: Part[] = [
  { kind: "room", seconds: 1.5 },
  { kind: "speech", seconds: 10.5 },
  { kind: "room", seconds: 3 },
];

function wavFile(parts: Part[]): Buffer {
  const audio = build(parts, RATE, 7);
  const samples = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i += 1) {
    samples[i] = Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767);
  }
  return encodeWav({ sampleRate: RATE, channels: 1, samples });
}

const FAKE_MICROPHONE = join(tmpdir(), "rawi-majlis-fake-microphone.wav");
writeFileSync(FAKE_MICROPHONE, wavFile(SPEECH));

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${FAKE_MICROPHONE}`,
    ],
  },
});

/**
 * A room that already holds LINES. Every line the host sends gets all of them back.
 * Given the browser context, it answers every tab, a tab the page opens too.
 */
async function fakeMajlisServer(target: Page | BrowserContext) {
  await target.route("**/api/majlis/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const room = `/api/majlis/rooms/${ROOM_ID}`;
    if (pathname === "/api/majlis/join") {
      return route.fulfill({ json: { room: ROOM, reader_id: "e2e-reader", lines: LINES, realtime: null } satisfies JoinResponse });
    }
    if (pathname === room) {
      return route.fulfill({ json: { room: ROOM, questions: [], realtime: null } satisfies RoomResponse });
    }
    if (pathname === `${room}/lines` && request.method() === "GET") {
      return route.fulfill({
        json: { room: { status: "open", line_count: LINES.length, phones: 1 }, lines: [] } satisfies LinesAfterResponse,
      });
    }
    if (pathname === `${room}/lines`) {
      return route.fulfill({
        json: {
          lines: LINES,
          delivered: true,
          translated: "all",
          reason: null,
          phones: 1,
          langs: ["en"],
          gap_ms: 0,
        } satisfies SendLinesResponse,
      });
    }
    if (pathname === `${room}/readers`) return route.fulfill({ json: { room: ROOM } });
    if (pathname === `${room}/host`) {
      return route.fulfill({ json: { room: ROOM, questions: [] } satisfies HostViewResponse });
    }
    return route.fulfill({ status: 404, json: { error: "not_found" } });
  });
}

// Before the fix, the caption list's screen reader line was placed from a
// box outside the list, at the end of all its lines. The page itself could
// then scroll that far into empty space: a swipe on the header of a long
// Majlis left a blank screen.

test("a phone in a long Majlis scrolls only its lines, never the page", async ({ page }) => {
  await fakeMajlisServer(page);
  await page.goto(`/majlis/join/${CODE}`);
  const lines = page.locator("[data-seq]");
  await expect(lines).toHaveCount(LINES.length);
  // The list follows the newest line.
  await expect(lines.last()).toBeInViewport();

  await page.mouse.move(200, 30);
  await page.mouse.wheel(0, 3000);
  const screen = await page.evaluate(() => {
    window.scrollTo(0, 5000);
    return {
      scrollY: window.scrollY,
      scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
      height: window.innerHeight,
    };
  });
  expect(screen.scrollY).toBe(0);
  expect(screen.scrollHeight).toBe(screen.height);
  await expect(lines.last()).toBeInViewport();
  await expect(page.getByRole("button", { name: "Ask a question" })).toBeInViewport();
});

test("the host's page ends at its last card after many lines went to the room", async ({ page, context }) => {
  await context.grantPermissions(["microphone"]);
  await fakeMajlisServer(page);
  await page.addInitScript(
    (record) => window.localStorage.setItem("rawi.majlis.hosts", JSON.stringify([record])),
    { roomId: ROOM_ID, token: "e2e-host-token", code: CODE, title: ROOM.title, nextSeq: 0, stageLang: "en", createdAt: CREATED },
  );
  await page.goto(`/majlis/host/${ROOM_ID}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  // The stub's first line goes to the room; the answer brings every line,
  // and the page shows the latest 40.
  const sent = page.locator('[role="region"][aria-label="Sent to the room"]');
  await expect(sent.getByText(LINES[LINES.length - 1].tr.en)).toBeAttached({ timeout: 30_000 });
  await page.getByRole("button", { name: "Stop listening" }).click();

  const height = await page.evaluate(() => {
    const main = document.querySelector("main");
    return {
      scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
      end: Math.ceil((main?.getBoundingClientRect().bottom ?? 0) + window.scrollY),
    };
  });
  expect(height.scrollHeight).toBeLessThanOrEqual(height.end);
  await page.evaluate(() => window.scrollTo(0, document.scrollingElement?.scrollHeight ?? 0));
  await expect(page.getByRole("button", { name: "End the Majlis" })).toBeInViewport();
});

// The poster of a room, to print for a wall or a table at a gathering. It
// opens from the host page, reads the room once and never calls the speech
// service, and prints on one A4 sheet.

function keepHostRecord(page: Page) {
  return page.addInitScript(
    (record) => window.localStorage.setItem("rawi.majlis.hosts", JSON.stringify([record])),
    { roomId: ROOM_ID, token: "e2e-host-token", code: CODE, title: ROOM.title, nextSeq: 0, stageLang: "en", createdAt: CREATED },
  );
}

async function sidewaysScroll(page: Page): Promise<number> {
  return page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth);
}

test("the host prints a poster of the room on one A4 sheet", async ({ page: host, context, baseURL }) => {
  await context.grantPermissions(["microphone"]);
  await fakeMajlisServer(context);
  await keepHostRecord(host);
  await host.goto(`/majlis/host/${ROOM_ID}`);
  await expect(host.getByText(/^The code works until .+, 24 hours after the start\./)).toBeVisible();
  // The host prints during the gathering: the poster opens in a tab of its
  // own and the microphone keeps sending to the room.
  await host.getByRole("button", { name: "Start listening" }).click();
  await expect(host.getByRole("button", { name: "Stop listening" })).toBeVisible();
  const opened = context.waitForEvent("page");
  await host.getByRole("link", { name: "Print a poster" }).click();
  const page = await opened;
  await expect(page).toHaveURL(new RegExp(`/majlis/host/${ROOM_ID}/poster$`));
  await expect(host).toHaveURL(new RegExp(`/majlis/host/${ROOM_ID}$`));

  await expect(page.getByRole("heading", { level: 1, name: "Print a poster" })).toBeVisible();
  const sheet = page.getByRole("region", { name: "The poster" });
  await expect(sheet.getByText("Evening Majlis")).toBeVisible();
  await expect(sheet.getByText("Scan to read along in your language")).toBeVisible();
  await expect(sheet.getByText("امسح الرمز لتقرأ النص بلغتك")).toBeVisible();
  await expect(sheet.getByText("123 456")).toBeVisible();
  await expect(sheet.getByRole("img", { name: `${new URL(baseURL ?? "").origin}/majlis/join/${CODE}` })).toBeVisible();
  await expect(sheet.getByText(/^This code works until .+\.$/)).toBeVisible();

  await page.getByLabel("Title on the poster").fill("Poetry night");
  await expect(sheet.getByText("Poetry night")).toBeVisible();
  await expect(sheet.getByText("Evening Majlis")).toHaveCount(0);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

  // In print, the sheet alone.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { level: 1, name: "Print a poster" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(sheet.getByText("Poetry night")).toBeVisible();
  const pdf = (await page.pdf({ format: "A4", printBackground: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page(?!s)/g)).toHaveLength(1);

  // Back on the host's tab, the microphone is still on.
  await page.close();
  await expect(host.getByRole("button", { name: "Stop listening" })).toBeVisible();
  await host.getByRole("button", { name: "Stop listening" }).click();
});

test("the poster page works in Arabic and wakes nothing", async ({ page }) => {
  const speech: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).port === "8000") speech.push(request.url());
  });
  await fakeMajlisServer(page);
  await keepHostRecord(page);
  await page.addInitScript(() => window.localStorage.setItem("rawi.lang", "ar"));
  await page.goto(`/majlis/host/${ROOM_ID}/poster`);

  await expect(page.getByRole("heading", { level: 1, name: "اطبع ملصقًا" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  const sheet = page.getByRole("region", { name: "الملصق" });
  await expect(sheet).toHaveAttribute("dir", "ltr");
  await expect(sheet.getByText("Scan to read along in your language")).toBeVisible();
  await expect(sheet.getByText("امسح الرمز لتقرأ النص بلغتك")).toBeVisible();
  await expect(page.getByRole("button", { name: "اطبع", exact: true })).toBeVisible();
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

  await page.emulateMedia({ media: "print" });
  const pdf = (await page.pdf({ format: "A4", printBackground: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page(?!s)/g)).toHaveLength(1);
  expect(speech).toEqual([]);
});
