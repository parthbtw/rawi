import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Browser,
  devices,
  expect,
  type Locator,
  type Page,
  type PlaywrightWorkerArgs,
  test,
} from "@playwright/test";
import { LANG_STORAGE_KEY } from "../i18n/LanguageProvider";
import { ar } from "../i18n/strings.ar";
import { en } from "../i18n/strings.en";
import { build } from "../tests/live/audio";
import { encodeWav } from "./wav";

// The Voice card maker on a short phone screen: 390 by 664 is an iPhone in
// Safari with its toolbar showing. Nothing may lie over the big Start
// recording button, so a tap anywhere on it starts recording, in English and
// in Arabic, both as the maker opens and once the button is scrolled into
// view.

// Taps at the left end, the middle and the right end of the button, near its
// top, on its middle line and near its bottom, where they are on screen.
async function expectNothingOver(page: Page, start: Locator, when: string) {
  const box = await start.boundingBox();
  expect(box, when).not.toBeNull();
  if (!box) return 0;
  const height = page.viewportSize()?.height ?? 0;
  let taps = 0;
  for (const y of [box.y + 6, box.y + box.height / 2, box.y + box.height - 6]) {
    if (y < 0 || y > height) continue;
    for (const x of [box.x + 12, box.x + box.width / 2, box.x + box.width - 12]) {
      const reaches = await start.evaluate(
        (button, [px, py]) => button.contains(document.elementFromPoint(px, py)),
        [x, y] as const,
      );
      expect(reaches, `${when}: a tap at ${Math.round(x)}, ${Math.round(y)} reaches Start recording`).toBe(true);
      taps += 1;
    }
  }
  return taps;
}

for (const [lang, t] of [
  ["en", en],
  ["ar", ar],
] as const) {
  test(`nothing covers the maker's Start recording button at 390 by 664 (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [LANG_STORAGE_KEY, lang] as const,
    );
    await page.goto("/card/new");
    await expect(page.getByRole("heading", { level: 1, name: t.voiceCard.makeTitle })).toBeVisible();

    // The sheet's own big button (the sheet is the page's main landmark).
    const start = page.getByRole("main").getByRole("button", { name: t.voiceCard.start });
    await expect(start).toBeVisible();
    await expectNothingOver(page, start, "as the maker opens");

    await start.scrollIntoViewIfNeeded();
    expect(await expectNothingOver(page, start, "scrolled into view")).toBe(9);
  });
}

// The stall card maker on a phone at 390 by 844, in English and in Arabic:
// Chromium's fake microphone plays made-up speech, the stub speech service
// captions it, and the maker goes on to the stall's About step. Nothing is
// published: the walk stops at the About step, and no card request leaves
// the page.
test.describe("the stall card maker", () => {
  // The fake microphone is a launch option, so these tests open a phone
  // browser of their own.
  let browser: Browser | null = null;
  test.afterEach(async () => {
    await browser?.close();
    browser = null;
  });

  async function phoneWithMicrophone(
    playwright: PlaywrightWorkerArgs["playwright"],
    baseURL: string | undefined,
    lang: "en" | "ar",
  ) {
    const rate = 48_000;
    const audio = build(
      [
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 6 },
        { kind: "room", seconds: 2 },
      ],
      rate,
      7,
    );
    const samples = new Int16Array(audio.length);
    for (let i = 0; i < audio.length; i += 1) samples[i] = Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767);
    const microphone = join(tmpdir(), "rawi-stall-card-fake-microphone.wav");
    writeFileSync(microphone, encodeWav({ sampleRate: rate, channels: 1, samples }));
    browser = await playwright.chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-audio-capture=${microphone}`,
      ],
    });
    const context = await browser.newContext({
      ...devices["Pixel 7"],
      viewport: { width: 390, height: 844 },
      baseURL,
      permissions: ["microphone"],
    });
    await context.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [LANG_STORAGE_KEY, lang] as const,
    );
    return context.newPage();
  }

  for (const [lang, t] of [
    ["en", en],
    ["ar", ar],
  ] as const) {
    test(`walks a stall card to its About step with a fake microphone (${lang})`, async ({ playwright, baseURL }) => {
      const page = await phoneWithMicrophone(playwright, baseURL, lang);
      const cardRequests: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/cards")) cardRequests.push(request.url());
      });

      await page.goto("/card/new");
      await expect(page.getByRole("heading", { level: 1, name: t.voiceCard.makeTitle })).toBeVisible();
      // A card about the person is chosen until the person picks the stall.
      await expect(page.getByRole("radio", { name: t.voiceCard.kindPerson })).toHaveAttribute("aria-checked", "true");
      await page.getByRole("radio", { name: t.voiceCard.kindStall }).click();
      await expect(page.getByText(t.voiceCard.stallIntro)).toBeVisible();

      await page.getByRole("main").getByRole("button", { name: t.voiceCard.start }).click();
      const stop = page.getByRole("button", { name: t.pill.stopRecording });
      await expect(stop).toBeVisible();
      await page.waitForTimeout(3500);
      await stop.click();

      // The stub speech service's words, ready to check.
      await expect(page.locator('[data-step="check"]')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("السلام عليكم ورحمة الله وبركاته").filter({ visible: true }).first()).toBeVisible();
      await page.getByRole("button", { name: t.voiceCard.next }).click();

      // The stall's About step: no person's name, the business name first.
      await expect(page.locator('[data-step="details"]')).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: t.voiceCard.stallDetailsTitle })).toBeVisible();
      for (const label of [t.voiceCard.businessName, t.voiceCard.offer, t.voiceCard.place, t.voiceCard.stallWhatsapp]) {
        await expect(page.getByLabel(label, { exact: true })).toBeVisible();
      }
      await expect(page.getByLabel(t.voiceCard.name, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: t.voiceCard.stallAgree }).click();
      for (const problem of [t.voiceCard.businessNameMissing, t.voiceCard.offerMissing, t.voiceCard.placeMissing]) {
        await expect(page.getByText(problem)).toBeVisible();
      }
      await expect(page.getByLabel(t.voiceCard.businessName, { exact: true })).toBeFocused();
      for (const point of Object.values(t.voiceCard.stallConsentPoints)) {
        await expect(page.getByText(point)).toBeVisible();
      }

      // Phone first: nothing scrolls sideways.
      expect(await page.evaluate(() => document.scrollingElement?.scrollWidth ?? 0)).toBeLessThanOrEqual(390);
      expect(cardRequests).toEqual([]);
    });
  }
});

// The example stall card and its poster, as a judge opens them from the
// README: a made up stall with a computer voice, labelled so on the page and
// on the poster, at 390 by 844 in English and in Arabic.
for (const [lang, t] of [
  ["en", en],
  ["ar", ar],
] as const) {
  test(`opens the example stall card and its poster (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [LANG_STORAGE_KEY, lang] as const,
    );
    await page.goto("/card/example-stall-dates");
    await expect(page.getByText(t.voiceCard.exampleStallNotice)).toBeVisible();
    await expect(page.getByText(t.voiceCard.stallLabel, { exact: true })).toBeVisible();
    await expect(page.getByText(t.voiceCard.exampleStall.offer).first()).toBeVisible();
    await expect(page.getByText("هلا والله، حياكم في بسطتنا في ليوا.").first()).toBeAttached();
    if (lang === "en") await expect(page.getByText("Hello and welcome to our stall in Liwa.")).toBeAttached();
    expect(await page.evaluate(() => document.scrollingElement?.scrollWidth ?? 0)).toBeLessThanOrEqual(390);

    // Its poster, from the more menu.
    await page.getByRole("button", { name: t.pill.more }).click();
    await page.getByRole("link", { name: t.voiceCard.printPoster }).click();
    await expect(page).toHaveURL(/\/cards\/print\?ids=example-stall-dates$/);
    const poster = page.getByRole("region", {
      name: t.voiceCard.stallHeading.replace("{name}", t.voiceCard.exampleStall.name),
    });
    await expect(poster).toBeVisible();
    await expect(poster.getByText(en.voiceCard.exampleStallNotice)).toBeVisible();
    await expect(poster.getByText(ar.voiceCard.exampleStallNotice)).toBeVisible();
    await expect(poster.getByText(en.voiceCard.posterScan)).toBeVisible();
    await expect(poster.getByText(ar.voiceCard.posterScan)).toBeVisible();
    await expect(poster.getByRole("img", { name: t.voiceCard.posterScan })).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement?.scrollWidth ?? 0)).toBeLessThanOrEqual(390);
  });
}
