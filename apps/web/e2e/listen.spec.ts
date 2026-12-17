import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SCREENS } from "../lib/app/screens";
import { build, type Part } from "../tests/live/audio";
import { encodeWav } from "./wav";

// The Listen screen against the stub speech service, with Chromium's fake
// microphone playing made-up speech. The stub answers each piece with its
// fixed sentences from the start, so a long stretch of speech reaches the
// sentences with heritage words (Al Dhafra, Liwa). English comes from the
// local stand-in for OpenAI.

const RATE = 48_000;
const SPEECH: Part[] = [
  { kind: "room", seconds: 1.5 },
  { kind: "speech", seconds: 10.5 },
  { kind: "room", seconds: 1.5 },
  { kind: "speech", seconds: 3 },
  { kind: "room", seconds: 3 },
];

function wavFile(parts: Part[]): Buffer {
  const audio = build(parts, RATE, 11);
  const samples = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i += 1) {
    samples[i] = Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767);
  }
  return encodeWav({ sampleRate: RATE, channels: 1, samples });
}

const FAKE_MICROPHONE = join(tmpdir(), "rawi-listen-fake-microphone.wav");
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

test("Listen captions the microphone with English, collects heritage words and offers a Voice card", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  const outside: string[] = [];
  page.on("request", (request) => {
    const { hostname } = new URL(request.url());
    if (hostname !== "localhost" && hostname !== "127.0.0.1") outside.push(request.url());
  });

  await page.goto("/listen");
  await expect(page.getByRole("heading", { name: "Listen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/home");
  const status = page.getByTestId("listen-status");
  await expect(status).toHaveText("Ready");
  await expect(page.getByTestId("listen-empty")).toBeVisible();

  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(status).toHaveAttribute("data-state", "listening");
  await expect(page.getByTestId("listen-mark")).toHaveAttribute("data-state", "meter");

  const lines = page.getByTestId("listen-line");
  await expect(lines.nth(2)).toBeVisible({ timeout: 25_000 });
  await expect(lines.first().locator('p[lang="ar"]')).toHaveText("السلام عليكم ورحمة الله وبركاته");
  await expect(lines.first().locator('p[lang="en"]')).toHaveText("Stand-in English for a line of 5 words");

  // Al Dhafra and Liwa are heritage words: marked in the line, then in the passport.
  // The first piece is cut sooner than the rest, and the stub starts its
  // sentences again in each piece, so the word can come in any line.
  await expect(lines.locator('[data-term-id="al-dhafra"]').first()).toHaveText("الظفرة");
  await expect(page.getByTestId("listen-passport")).toHaveAttribute("data-count", /^[1-9]\d*$/, { timeout: 5_000 });

  await page.getByRole("button", { name: "Stop" }).click();
  await expect(status).toHaveText("Stopped", { timeout: 15_000 });
  // Every line has its English, or says it has none, a few seconds after Stop.
  await expect(lines.and(page.locator('[data-english="pending"]'))).toHaveCount(0, { timeout: 7_000 });
  await expect(lines.and(page.locator('[data-english="ready"]'))).toHaveCount(await lines.count());
  // The card maker's own pull request turns it on (lib/app/screens.ts).
  const save = page.getByRole("link", { name: "Save as Voice card" });
  if (SCREENS.voiceCardNew.ready) await expect(save).toHaveAttribute("href", SCREENS.voiceCardNew.href);
  else await expect(save).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start again" })).toBeVisible();

  // The screen never scrolls. Scrolled, it showed its black ground as a
  // block under Start again; the captions list was long enough to give it a
  // hidden scroll range.
  const sheet = page.locator('section[aria-labelledby="listen-status"]');
  const screen = await sheet.evaluate((element) => {
    const box = element.parentElement as HTMLElement;
    box.scrollTop = 400;
    return { scrollTop: box.scrollTop, bottom: element.getBoundingClientRect().bottom, height: window.innerHeight };
  });
  expect(screen.scrollTop).toBe(0);
  expect(screen.bottom).toBe(screen.height);
  expect(outside).toEqual([]);
});

test("Listen reads right to left in Arabic, and the check page stays English", async ({ page, context }) => {
  await context.addInitScript(() => window.localStorage.setItem("rawi.lang", "ar"));
  await page.goto("/listen");
  await expect(page.getByRole("heading", { name: "استمع" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("button", { name: "ابدأ الاستماع" })).toBeVisible();

  await page.goto("/listen/check");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("Listen on a phone on its side keeps the meter and the controls in view", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/listen");
  await expect(page.getByRole("heading", { name: "Listen" })).toBeVisible();
  const mark = page.getByTestId("listen-mark").locator("svg");
  // A short screen draws the meter at the short mark size, 64 px.
  await expect(mark).toHaveAttribute("width", "64");
  const markBox = await mark.boundingBox();
  const sheetBox = await page.locator('section[aria-labelledby="listen-status"]').boundingBox();
  expect(markBox).not.toBeNull();
  expect(sheetBox).not.toBeNull();
  // Nothing of the meter is under the sheet.
  expect((markBox?.y ?? 0) + (markBox?.height ?? 0)).toBeLessThanOrEqual(sheetBox?.y ?? 0);
  await expect(page.getByRole("button", { name: "Start listening" })).toBeInViewport();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sideways).toBeLessThanOrEqual(0);

  // Upright again, the meter is full size.
  await page.setViewportSize({ width: 412, height: 839 });
  await expect(mark).toHaveAttribute("width", "148");
});
