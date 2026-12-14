import { expect, test, type Page } from "@playwright/test";
import glossary from "@rawi/glossary";
import { SCREENS } from "../lib/app/screens";
import saved from "../lib/stories/saved.json";
import { toneWav } from "./wav";

// The Clip path a tester follows on a phone: saved stories that play at once
// from saved captions without the speech model, and an upload that wakes the
// stub speech service to write captions.

const ASR_URL = "http://127.0.0.1:8000";
const STAND_IN_URL = "http://127.0.0.1:8787";
const UPLOAD = /upload your own audio file/i;

const HERITAGE = saved.stories.find((story) => story.id === "heritage-2");
if (!HERITAGE) throw new Error("saved.json has no heritage-2 story");

async function translationCalls(page: Page): Promise<number> {
  const response = await page.request.get(`${STAND_IN_URL}/stats`);
  return (await response.json()).translationCalls;
}

function arabicLines(page: Page) {
  return page.getByTestId("caption-line").locator('p[lang="ar"]');
}

function englishLines(page: Page) {
  return page.getByTestId("caption-line").locator('p[lang="en"]');
}

async function openStory(page: Page, id = "heritage-2") {
  await page.goto(`/story/${id}`);
  await expect(page.getByTestId("caption-line").first()).toBeVisible();
  // The audio is ready once the play button can be pressed.
  await expect(page.getByTestId("play-button")).toBeEnabled();
}

async function upload(page: Page, name: string, buffer: Buffer, mimeType = "audio/wav") {
  await page.getByLabel(UPLOAD).setInputFiles({ name, mimeType, buffer });
}

test("a saved story plays at once with captions, English lines and the model ID, without the speech model", async ({
  page,
}) => {
  const speechCalls: string[] = [];
  const translateCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(ASR_URL)) speechCalls.push(request.url());
    if (request.url().endsWith("/api/translate")) translateCalls.push(request.url());
  });

  await page.goto("/clip");
  await page.getByRole("link", { name: /A wedding, lunch and the fish market/ }).click();
  await expect(page).toHaveURL(/\/story\/heritage-2$/);
  const lines = page.getByTestId("caption-line");
  await expect(lines).toHaveCount(HERITAGE.segments.length);

  const arabic = arabicLines(page).first();
  await expect(arabic).toHaveAttribute("dir", "rtl");
  await expect(arabic).toHaveCSS("direction", "rtl");
  await expect(arabic).not.toBeEmpty();

  // Every caption has its saved English line under it.
  const english = englishLines(page);
  await expect(english).toHaveCount(HERITAGE.segments.length);
  for (const [index, segment] of HERITAGE.segments.entries()) {
    await expect(english.nth(index)).toHaveText(segment.en as string);
  }

  // The page says which model wrote the captions and the English, and that
  // they are saved.
  await expect(page.getByText("Saved captions", { exact: false }).first()).toBeVisible();
  await expect(page.getByTestId("model-id")).toHaveText(HERITAGE.captions.model_id);
  await expect(page.getByTestId("translation-model")).toHaveText(saved.english_model);
  // Screens visited before stay in the page, hidden, so only visible text counts.
  await expect(page.getByText("not checked by a native speaker").filter({ visible: true })).toBeVisible();

  // Playing it calls nothing either.
  await page.getByTestId("play-button").click();
  await expect(lines.first()).toHaveAttribute("aria-current", "true");
  expect(speechCalls).toEqual([]);
  expect(translateCalls).toEqual([]);

  // The page fits a phone screen without sideways scrolling.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a real speech story names Mixat, its licence and that it is a chosen example", async ({ page }) => {
  await openStory(page, "mixat-test-00564");
  await expect(page.getByText("Maryam Khalifa Al Ali and Hanan Aldarmaki")).toBeVisible();
  await expect(page.getByText(/chosen examples where general speech models go wrong/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Mixat on Hugging Face" })).toHaveAttribute(
    "href",
    "https://huggingface.co/datasets/sqrk/mixat-tri",
  );
  await expect(page.getByRole("link", { name: "Licence text" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  );
});

test("Clip lists every saved story with its credit and the chosen examples label", async ({ page }) => {
  await page.goto("/clip");
  for (const story of saved.stories) {
    await expect(page.locator(`a[href="/story/${story.id}"]`)).toHaveCount(1);
  }
  await expect(page.getByText("Real speech, from Mixat")).toBeVisible();
  await expect(page.getByText(/Chosen examples where general speech models go wrong/).first()).toBeVisible();
  await expect(page.getByText("Maryam Khalifa Al Ali and Hanan Aldarmaki", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Licence text" })).toHaveCount(1);
});

test("Clip puts the upload of your own clip first, in view on a phone with its toolbars", async ({ page }) => {
  // Every tester captions a clip of their own, so the upload must not hide
  // under the saved stories. 390 by 664 is an iPhone's view with Safari's bars.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/clip");
  const choose = page.getByText("Choose an audio file");
  await expect(choose).toBeVisible();
  const box = await choose.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.y ?? Number.POSITIVE_INFINITY) + (box?.height ?? 0)).toBeLessThanOrEqual(664);
  const own = await page.getByRole("heading", { name: "Your own clip" }).boundingBox();
  const saved = await page.getByRole("heading", { name: "Saved stories" }).boundingBox();
  expect(own?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(saved?.y ?? 0);
});

test("captions follow the audio and a tap on a time plays from that line", async ({ page }) => {
  await openStory(page);
  const lines = page.getByTestId("caption-line");
  const audio = page.locator("audio");
  await expect(audio).toHaveJSProperty("paused", true);

  const second = HERITAGE.segments[1];
  await lines.nth(1).getByRole("button", { name: /^Play from/ }).click();
  await expect(lines.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(lines.nth(0)).not.toHaveAttribute("aria-current", "true");
  const position = await audio.evaluate((element: HTMLAudioElement) => element.currentTime);
  expect(position).toBeGreaterThanOrEqual(second.start - 0.1);
  expect(position).toBeLessThan(HERITAGE.segments[2].start);

  // Moving the audio moves the highlighted line.
  await audio.evaluate((element: HTMLAudioElement) => {
    element.pause();
    element.currentTime = 1;
  });
  await expect(lines.nth(0)).toHaveAttribute("aria-current", "true");
  await expect(lines.nth(1)).not.toHaveAttribute("aria-current", "true");

  // Lines still to come keep their full contrast: only a band marks the line
  // being heard, and nothing stays greyed out once a line has faded in.
  await expect
    .poll(async () =>
      lines.evaluateAll((items) => [
        ...new Set(
          items.flatMap((item) =>
            [item, ...item.querySelectorAll("p, button")].map((node) => getComputedStyle(node).opacity),
          ),
        ),
      ]),
    )
    .toEqual(["1"]);

  // Every control on the player is at least 44 points both ways.
  for (const control of [
    page.getByTestId("play-button"),
    lines.nth(2).getByRole("button", { name: /^Play from/ }),
    page.getByTestId("term-chip").first(),
  ]) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});

test("a heritage word opens its sheet from the glossary, and heard words go to the passport", async ({ page }) => {
  await openStory(page);
  const bisht = glossary.terms.find((term) => term.id === "bisht");
  if (!bisht) throw new Error("the glossary has no bisht entry");

  // Tap the Arabic word inside the caption.
  const termInCaption = page.getByTestId("caption-line").locator('[data-term-id="bisht"]');
  await expect(termInCaption).toHaveCount(1);
  await termInCaption.click();
  const sheet = page.getByRole("dialog");
  const card = sheet.getByTestId("term-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(bisht.explanation_en);
  await expect(card).toContainText(bisht.al_dhafra_connection);
  await expect(card).toContainText(bisht.transliteration);
  await expect(card.locator(`a[href="${bisht.source_url}"]`)).toHaveCount(1);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("term-card")).toHaveCount(0);

  // The same sheet opens from the Latin letter name under the line.
  await page.getByTestId("term-chip").filter({ hasText: bisht.transliteration }).click();
  await expect(page.getByRole("dialog").getByTestId("term-card")).toContainText(bisht.explanation_en);
  await page.keyboard.press("Escape");

  // Playing the line collects its heritage word on this phone.
  const counter = page.getByTestId("passport-count");
  await expect(counter).toHaveAccessibleName("Word passport, 0 words");
  await page.getByTestId("play-button").click();
  await expect(counter).toHaveAccessibleName("Word passport, 1 word");
  // Once it links to the passport, the link is named by what it holds, not
  // by an aria-label that hides the number shown.
  if (SCREENS.passport.ready) await expect(counter).not.toHaveAttribute("aria-label");
  const stored = await page.evaluate(() => window.localStorage.getItem("rawi.passport.v1"));
  expect(stored).toContain('"bisht"');
});

test("two heritage terms in one caption are listed with a comma between them", async ({ page }) => {
  const majlis = glossary.terms.find((term) => term.id === "majlis");
  const gahwa = glossary.terms.find((term) => term.id === "gahwa");
  if (!majlis || !gahwa) throw new Error("the glossary has no majlis or gahwa entry");

  await page.route(`${ASR_URL}/transcribe`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "http://localhost:3000" },
      body: JSON.stringify({
        model_id: "stub",
        language: "ar",
        duration: 8,
        segments: [
          { id: 0, start: 0, end: 4, text: `جلسنا في ال${majlis.term} وشربنا ال${gahwa.term}` },
          { id: 1, start: 4, end: 8, text: `رجعنا إلى ال${majlis.term}` },
        ],
      }),
    }),
  );
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  const lines = page.getByTestId("caption-line");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0).getByTestId("term-chip")).toHaveCount(2);
  await expect(lines.nth(0).getByTestId("term-chips")).toHaveText(
    `Heritage terms: ${majlis.transliteration}, ${gahwa.transliteration}`,
  );
  // One term alone gets no comma.
  await expect(lines.nth(1).getByTestId("term-chips")).toHaveText(
    `Heritage terms: ${majlis.transliteration}`,
  );
});

test("an uploaded file is captioned with English lines, even when the browser labels it oddly", async ({ page }) => {
  await page.goto("/clip");
  const sent: string[] = [];
  const translateBodies: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/transcribe")) sent.push(request.url());
    if (request.url().endsWith("/api/translate")) translateBodies.push(request.postData() ?? "");
  });
  await upload(page, "my recording.wav", toneWav(8), "audio/wave");
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("model-id")).toHaveText("stub");
  await expect(page.getByTestId("play-button")).toBeVisible();
  for (let i = 0; i < 3; i += 1) {
    await expect(englishLines(page).nth(i)).toContainText("Stand-in English");
  }
  await expect(page.getByTestId("translation-model")).toHaveText("gpt-6-luna");

  // The audio went from the browser straight to the speech service, and only
  // text went to the app's own server.
  expect(sent).toEqual([`${ASR_URL}/transcribe`]);
  expect(translateBodies.length).toBeGreaterThan(0);
  for (const body of translateBodies) {
    expect(body.length).toBeLessThan(8000);
    expect(Object.keys(JSON.parse(body))).toEqual(["lines"]);
  }
});

test("captioning the same clip again costs no new translation", async ({ page }) => {
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(englishLines(page).last()).toContainText("Stand-in English");
  const before = await translationCalls(page);
  expect(before).toBeGreaterThan(0);

  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(englishLines(page).last()).toContainText("Stand-in English");
  expect(await translationCalls(page)).toBe(before);
});

test("a clip with no speech says so", async ({ page }) => {
  await page.goto("/clip");
  await upload(page, "short.wav", toneWav(0.5));
  await expect(page.getByText("No speech was found in this clip.")).toBeVisible();
  await expect(page.getByTestId("model-id")).toHaveText("stub");
});

test("problems are explained in plain words", async ({ page }) => {
  await page.goto("/clip");

  // Not audio: refused in the browser, nothing is sent.
  let uploads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/transcribe")) uploads += 1;
  });
  await upload(page, "holiday.mov", Buffer.from("not audio"), "video/quicktime");
  await expect(page.getByTestId("clip-error")).toContainText("Video files are not supported");
  expect(uploads).toBe(0);

  // Longer than 5 minutes: the speech service refuses it.
  await upload(page, "long.wav", toneWav(301, 8000));
  await expect(page.getByTestId("clip-error")).toContainText("longer than 5 minutes");
  expect(uploads).toBe(1);

  // A good clip afterwards clears the message.
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByText("longer than 5 minutes")).toHaveCount(0);
});

test("captions still show when translation is refused", async ({ page }) => {
  await page.route("**/api/translate", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "rate_limited",
          message: "Too many translation requests from this device. Try again in a few minutes.",
        },
      }),
    }),
  );
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(arabicLines(page).first()).not.toBeEmpty();
  await expect(page.getByText(/English lines are missing: Too many translation requests/)).toBeVisible();
  await expect(englishLines(page).first()).toHaveText("This line could not be translated.");
});

test("the translation route refuses oversized and cross-site requests", async ({ request }) => {
  const tooMany = await request.post("/api/translate", {
    data: { lines: Array.from({ length: 21 }, (_, id) => ({ id, text: "x" })) },
  });
  expect(tooMany.status()).toBe(413);

  const crossSite = await request.post("/api/translate", {
    data: { lines: [{ id: 0, text: "x" }] },
    headers: { origin: "https://example.com" },
  });
  expect(crossSite.status()).toBe(403);

  const wrongMethod = await request.get("/api/translate");
  expect(wrongMethod.status()).toBe(405);
});

test("opening the app never wakes the speech model", async ({ page }) => {
  const speechCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(ASR_URL)) speechCalls.push(request.url());
  });
  for (const path of ["/", "/home", "/clip", "/story/heritage-2", "/word/mazayna", "/search", "/more"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(speechCalls).toEqual([]);
});

test("an upload checks the speech service once and names the model", async ({ page }) => {
  let healthCalls = 0;
  page.on("request", (request) => {
    if (request.url() === `${ASR_URL}/health`) healthCalls += 1;
  });
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("service-status")).toContainText("Speech model ready: stub");
  await page.waitForTimeout(1500);
  expect(healthCalls).toBe(1);
});

test("the page says how long a sleeping speech model takes to start", async ({ page }) => {
  // Hold both answers back, as a sleeping service does.
  await page.route(`${ASR_URL}/health`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.route(`${ASR_URL}/transcribe`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  const status = page.getByTestId("service-status");
  await expect(status).toContainText("usually takes about 30 seconds and can take a few minutes");
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("service-status")).toContainText("Speech model ready: stub");
});

test("a speech model that gave no answer can be checked again with one tap", async ({ page }) => {
  // The first check and the first upload both fail, as they do when the
  // service takes too long to wake.
  let healthCalls = 0;
  await page.route(`${ASR_URL}/health`, async (route) => {
    healthCalls += 1;
    if (healthCalls === 1) await route.abort("failed");
    else await route.continue();
  });
  await page.route(`${ASR_URL}/transcribe`, (route) => route.abort("failed"));
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  const status = page.getByTestId("service-status");
  await expect(status).toContainText("no answer yet. It may still be waking up");
  // No second call until the visitor asks for one.
  await page.waitForTimeout(1500);
  expect(healthCalls).toBe(1);
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(status).toContainText("Speech model ready: stub");
  await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(0);
  expect(healthCalls).toBe(2);
});

test("a clip that works keeps the model shown as ready when the first check fails late", async ({ page }) => {
  // The health call stays open while a clip is captioned, then fails.
  let failed = false;
  await page.route(`${ASR_URL}/health`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.abort("failed");
    failed = true;
  });
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  const status = page.getByTestId("service-status");
  await expect(status).toContainText("Speech model ready: stub");
  await expect.poll(() => failed, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(500);
  await expect(status).toContainText("Speech model ready: stub");
  await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(0);
});

test("a late answer to the check adds the model revision", async ({ page }) => {
  // The health call answers after the clip has already been captioned.
  let answered = false;
  await page.route(`${ASR_URL}/health`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "http://localhost:3000" },
      body: JSON.stringify({
        status: "ok",
        model_id: "stub",
        model_revision: "0123456789abcdef0123456789abcdef01234567",
        streaming: false,
      }),
    });
    answered = true;
  });
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  const status = page.getByTestId("service-status");
  await expect(status).toContainText("Speech model ready: stub");
  await expect.poll(() => answered, { timeout: 10_000 }).toBe(true);
  await expect(status).toContainText("Speech model ready: stub (revision 0123456789ab)");
});

test("a failed first call can be tried again with one tap", async ({ page }) => {
  // The first upload fails as it does when the model is still starting.
  let attempts = 0;
  await page.route(`${ASR_URL}/transcribe`, async (route) => {
    attempts += 1;
    if (attempts === 1) await route.abort("failed");
    else await route.continue();
  });
  await page.goto("/clip");
  await upload(page, "ok.wav", toneWav(8));
  await expect(page.getByTestId("clip-error")).toContainText("could not be reached. It may still be waking up");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("clip-error")).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("a file the service will never accept offers no retry", async ({ page }) => {
  await page.goto("/clip");
  await upload(page, "long.wav", toneWav(301, 8000));
  await expect(page.getByTestId("clip-error")).toContainText("longer than 5 minutes");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});
