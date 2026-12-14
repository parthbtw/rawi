import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build, type Part } from "../tests/live/audio";
import { encodeWav } from "./wav";

// The live captions check page (/listen/check) against the stub speech
// service, with Chromium's fake microphone playing made-up speech: loud
// stretches with the rhythm of syllables, separated by pauses. The stub
// answers every piece with its fixed sentences, so these tests check the
// path (microphone, cutting, sending, captions, delay readout), not words.

const RATE = 48_000;
const PHRASES: Part[] = [
  { kind: "room", seconds: 1.5 },
  { kind: "speech", seconds: 2.6 },
  { kind: "room", seconds: 1.2 },
  { kind: "speech", seconds: 3.2 },
  { kind: "room", seconds: 1.2 },
  { kind: "speech", seconds: 2.8 },
  { kind: "room", seconds: 2 },
];

function wavFile(parts: Part[]): Buffer {
  const audio = build(parts, RATE, 7);
  const samples = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i += 1) {
    samples[i] = Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767);
  }
  return encodeWav({ sampleRate: RATE, channels: 1, samples });
}

// Chromium plays this file, over and over, as the microphone.
const FAKE_MICROPHONE = join(tmpdir(), "rawi-live-fake-microphone.wav");
writeFileSync(FAKE_MICROPHONE, wavFile(PHRASES));

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${FAKE_MICROPHONE}`,
    ],
  },
});

const FIRST_SENTENCE = "السلام عليكم ورحمة الله وبركاته";

function watchRequests(page: Page) {
  const transcribe: string[] = [];
  const translate: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/transcribe")) transcribe.push(request.url());
    if (request.url().includes("/api/translate")) translate.push(request.url());
  });
  return { transcribe, translate };
}

test("the check page captions the microphone phrase by phrase and shows the delay", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  const requests = watchRequests(page);
  await page.goto("/listen/check");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.getByTestId("live-permission")).toHaveAttribute("data-permission", "granted");

  // The Listen screen wakes the model as it opens; here a button does it.
  await expect(page.getByTestId("live-activity")).toHaveAttribute("data-activity", "off");
  await page.getByRole("button", { name: "Wake the speech model" }).click();
  await expect(page.getByTestId("live-activity")).toHaveAttribute("data-activity", "ready");
  await expect(page.getByTestId("live-service")).toHaveAttribute("data-service", "ready");

  await page.getByLabel("Turn off the browser's voice processing").check();
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "listening");
  await expect(page.getByTestId("live-service")).toHaveAttribute("data-service", "ready");
  await expect(page.getByText("Audio capture: worklet")).toBeVisible();
  // Someone speaks within the first seconds of the fake microphone.
  await expect(page.getByTestId("live-activity")).toHaveAttribute("data-activity", "hearing", {
    timeout: 10_000,
  });

  // A phrase is captioned after its pause, and the next ones follow.
  await expect(page.getByTestId("live-line").first()).toHaveText(FIRST_SENTENCE, {
    timeout: 20_000,
  });
  await expect
    .poll(async () => page.getByTestId("live-piece").count(), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(3);
  const delay = page.getByTestId("live-delay");
  expect(Number(await delay.getAttribute("data-count"))).toBeGreaterThanOrEqual(3);
  console.log(`Delay with the stub service: ${await delay.textContent()}`);
  for (const row of await page.getByTestId("live-piece").all()) {
    console.log(`  ${(await row.innerText()).replace(/\s+/g, " ")}`);
  }

  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "stopped");
  expect(requests.transcribe.every((url) => url.startsWith("http://127.0.0.1:8000/"))).toBe(true);
  expect(requests.translate).toEqual([]);
});

test("saved captions stand in for the speech service on builds it does not answer", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  const requests = watchRequests(page);
  await page.goto("/listen/check");
  await page.getByLabel("Turn off the browser's voice processing").check();
  await page.getByLabel("Use saved captions instead of the speech service").check();
  await expect(page.getByTestId("live-saved-note")).toBeVisible();
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByTestId("live-service")).toContainText("saved captions");
  await expect(page.getByTestId("live-line").first()).toHaveText(FIRST_SENTENCE, {
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "stopped");
  expect(requests.transcribe).toEqual([]);
});

test("a recorded clip can stand in for the microphone and ends by itself", async ({ page }) => {
  await page.goto("/listen/check");
  await page.getByLabel("Or caption a recorded clip").setInputFiles({
    name: "phrases.wav",
    mimeType: "audio/wav",
    buffer: wavFile(PHRASES),
  });
  await page.getByLabel("Play the clip aloud").uncheck();
  await page.getByRole("button", { name: "Caption the clip" }).click();
  await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "listening");
  // The clip lasts 14.5 s and plays in real time.
  await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "stopped", {
    timeout: 40_000,
  });
  await expect(page.getByTestId("live-line")).toHaveCount(3 * 2, { timeout: 5_000 });
  await expect(page.getByTestId("live-line").first()).toHaveText(FIRST_SENTENCE);
  await expect(page.getByTestId("live-piece")).toHaveCount(3);
});
