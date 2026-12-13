import { expect, test, type Page } from "@playwright/test";
import glossary from "@rawi/glossary";
import { toneWav } from "./wav";

// The clip path a tester follows on a phone, against the stub speech
// service: play a sample, read timed captions, read the English lines, open
// a heritage term.

const ASR_URL = "http://127.0.0.1:8000";
const STAND_IN_URL = "http://127.0.0.1:8787";

async function translationCalls(page: Page): Promise<number> {
  const response = await page.request.get(`${STAND_IN_URL}/stats`);
  return (await response.json()).translationCalls;
}

async function playSample(page: Page) {
  await page.goto("/clip");
  await page.getByRole("button", { name: "A wedding, lunch and the fish market" }).click();
  await expect(page.getByTestId("caption-line").first()).toBeVisible();
}

test("a sample clip gives timed Arabic captions, English lines and the model ID", async ({
  page,
}) => {
  const audioUploads: string[] = [];
  const translateBodies: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    if (request.url().endsWith("/transcribe")) audioUploads.push(request.url());
    if (request.url().endsWith("/api/translate")) {
      translateBodies.push(request.postData() ?? "");
    }
  });

  await playSample(page);

  // The page says where the sample speech comes from.
  await expect(page.getByText("not checked by a native speaker")).toBeVisible();
  await expect(page.getByText("Maryam Khalifa Al Ali and Hanan Aldarmaki")).toBeVisible();
  await expect(
    page.getByText("chosen examples where general speech models go wrong"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Mixat on Hugging Face" })).toHaveAttribute(
    "href",
    "https://huggingface.co/datasets/sqrk/mixat-tri",
  );
  await expect(page.getByRole("link", { name: "Licence text" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  );
  await expect(
    page.getByRole("button", { name: "Real speech, from Mixat" }),
  ).toHaveCount(4);

  // The stub speaks 7 sentences in a 20 second clip.
  const lines = page.getByTestId("caption-line");
  await expect(lines).toHaveCount(7);

  const arabic = page.getByTestId("caption-ar").first();
  await expect(arabic).toHaveAttribute("dir", "rtl");
  await expect(arabic).toHaveAttribute("lang", "ar");
  await expect(arabic).toHaveCSS("direction", "rtl");
  await expect(arabic).not.toBeEmpty();

  // Every caption gets an English line under it.
  const english = page.getByTestId("caption-en");
  await expect(english).toHaveCount(7);
  for (let i = 0; i < 7; i += 1) {
    await expect(english.nth(i)).toContainText("Stand-in English");
  }

  await expect(page.getByTestId("model-id")).toHaveText("stub");
  await expect(page.getByTestId("translation-model")).toHaveText("gpt-6-luna");

  // The audio went from the browser straight to the speech service, and only
  // text went to the app's own server.
  expect(audioUploads).toEqual([`${ASR_URL}/transcribe`]);
  expect(translateBodies.length).toBeGreaterThan(0);
  for (const body of translateBodies) {
    expect(body.length).toBeLessThan(8000);
    expect(Object.keys(JSON.parse(body))).toEqual(["lines"]);
  }

  // The page fits a phone screen without sideways scrolling.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("captions follow the audio and a tap on a time plays from that line", async ({ page }) => {
  await playSample(page);
  const lines = page.getByTestId("caption-line");
  const audio = page.locator("audio");
  await expect(audio).toHaveJSProperty("paused", true);

  // The third stub sentence starts 6.2 seconds in.
  await lines.nth(2).getByRole("button", { name: /^Play from/ }).click();
  await expect(lines.nth(2)).toHaveAttribute("aria-current", "true");
  await expect(lines.nth(1)).not.toHaveAttribute("aria-current", "true");
  const position = await audio.evaluate((element: HTMLAudioElement) => element.currentTime);
  expect(position).toBeGreaterThanOrEqual(6.1);
  expect(position).toBeLessThan(9.5);

  // Moving the audio moves the highlighted line.
  await audio.evaluate((element: HTMLAudioElement) => {
    element.pause();
    element.currentTime = 1;
  });
  await expect(lines.nth(0)).toHaveAttribute("aria-current", "true");
  await expect(lines.nth(2)).not.toHaveAttribute("aria-current", "true");
});

test("a heritage term opens its explanation from the glossary", async ({ page }) => {
  await playSample(page);
  const mazayna = glossary.terms.find((term) => term.id === "mazayna");
  if (!mazayna) throw new Error("the glossary has no mazayna entry");

  // Tap the Arabic word inside the caption.
  const termInCaption = page.locator('[data-term-id="mazayna"]');
  await expect(termInCaption).toHaveCount(1);
  await termInCaption.click();
  const card = page.getByTestId("term-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("term-explanation")).toHaveText(mazayna.explanation_en);
  await expect(card).toContainText(mazayna.al_dhafra_connection);
  await expect(card).toContainText(mazayna.transliteration);
  await expect(card.getByRole("link", { name: "Source" })).toHaveAttribute(
    "href",
    mazayna.source_url,
  );

  await card.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("term-card")).toHaveCount(0);

  // The same explanation opens from the Latin letter name under the line.
  await page.getByTestId("term-chip").filter({ hasText: mazayna.transliteration }).click();
  await expect(page.getByTestId("term-explanation")).toHaveText(mazayna.explanation_en);
});

test("two heritage terms in one caption are listed with a comma between them", async ({
  page,
}) => {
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
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "ok.wav",
    mimeType: "audio/wav",
    buffer: toneWav(8),
  });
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

test("replaying a sample costs no new translation", async ({ page }) => {
  await playSample(page);
  await expect(page.getByTestId("caption-en").last()).toContainText("Stand-in English");
  const before = await translationCalls(page);
  expect(before).toBeGreaterThan(0);

  await playSample(page);
  await expect(page.getByTestId("caption-en").last()).toContainText("Stand-in English");
  expect(await translationCalls(page)).toBe(before);
});

test("an uploaded file is captioned, even when the browser labels it oddly", async ({ page }) => {
  await page.goto("/clip");
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/transcribe")) sent.push(request.postData() ?? "");
  });
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "my recording.wav",
    mimeType: "audio/wave",
    buffer: toneWav(8),
  });
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("model-id")).toHaveText("stub");
  await expect(page.locator("audio")).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("a clip with no speech says so", async ({ page }) => {
  await page.goto("/clip");
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "short.wav",
    mimeType: "audio/wav",
    buffer: toneWav(0.5),
  });
  await expect(page.getByText("No speech was found in this clip.")).toBeVisible();
  await expect(page.getByTestId("model-id")).toHaveText("stub");
});

test("problems are explained in plain words", async ({ page }) => {
  await page.goto("/clip");
  const upload = page.getByLabel(/upload your own audio file/);

  // Not audio: refused in the browser, nothing is sent.
  let uploads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/transcribe")) uploads += 1;
  });
  await upload.setInputFiles({
    name: "holiday.mov",
    mimeType: "video/quicktime",
    buffer: Buffer.from("not audio"),
  });
  await expect(page.getByTestId("clip-error")).toContainText("Video files are not supported");
  expect(uploads).toBe(0);

  // Longer than 5 minutes: the speech service refuses it.
  await upload.setInputFiles({
    name: "long.wav",
    mimeType: "audio/wav",
    buffer: toneWav(301, 8000),
  });
  await expect(page.getByTestId("clip-error")).toContainText("longer than 5 minutes");
  expect(uploads).toBe(1);

  // A good clip afterwards clears the message.
  await upload.setInputFiles({ name: "ok.wav", mimeType: "audio/wav", buffer: toneWav(8) });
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
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "ok.wav",
    mimeType: "audio/wav",
    buffer: toneWav(8),
  });
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("caption-ar").first()).not.toBeEmpty();
  await expect(page.getByText(/English lines are missing: Too many translation requests/)).toBeVisible();
  await expect(page.getByTestId("caption-en").first()).toHaveText("(No English line.)");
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

test("the page checks the speech service once when it opens", async ({ page }) => {
  let healthCalls = 0;
  page.on("request", (request) => {
    if (request.url() === `${ASR_URL}/health`) healthCalls += 1;
  });
  await page.goto("/clip");
  await expect(page.getByTestId("service-status")).toContainText("Speech model ready: stub");
  await page.waitForTimeout(1500);
  expect(healthCalls).toBe(1);
});

test("the page says how long a sleeping speech model takes to start", async ({ page }) => {
  // Hold the health answer back, as a sleeping service does.
  await page.route(`${ASR_URL}/health`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.goto("/clip");
  const status = page.getByTestId("service-status");
  await expect(status).toContainText("usually takes about 30 seconds and can take a few minutes");
  await expect(status).toContainText("Speech model ready: stub");
});

test("a speech model that gave no answer can be checked again with one tap", async ({
  page,
}) => {
  // The first check fails, as it does when the service takes too long to wake.
  let healthCalls = 0;
  await page.route(`${ASR_URL}/health`, async (route) => {
    healthCalls += 1;
    if (healthCalls === 1) await route.abort("failed");
    else await route.continue();
  });
  await page.goto("/clip");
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

test("a clip that works keeps the model shown as ready when the first check fails late", async ({
  page,
}) => {
  // The health call stays open while a clip is captioned, then fails.
  let failed = false;
  await page.route(`${ASR_URL}/health`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.abort("failed");
    failed = true;
  });
  await page.goto("/clip");
  const status = page.getByTestId("service-status");
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "ok.wav",
    mimeType: "audio/wav",
    buffer: toneWav(8),
  });
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(status).toContainText("Speech model ready: stub");
  await expect.poll(() => failed, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(500);
  await expect(status).toContainText("Speech model ready: stub");
  await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(0);
});

test("a late answer to the first check adds the model revision", async ({ page }) => {
  // The health call answers after a clip has already been captioned.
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
  const status = page.getByTestId("service-status");
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "ok.wav",
    mimeType: "audio/wav",
    buffer: toneWav(8),
  });
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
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
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "ok.wav",
    mimeType: "audio/wav",
    buffer: toneWav(8),
  });
  await expect(page.getByTestId("clip-error")).toContainText(
    "could not be reached. It may still be waking up",
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("caption-line")).toHaveCount(3);
  await expect(page.getByTestId("clip-error")).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("a file the service will never accept offers no retry", async ({ page }) => {
  await page.goto("/clip");
  await page.getByLabel(/upload your own audio file/).setInputFiles({
    name: "long.wav",
    mimeType: "audio/wav",
    buffer: toneWav(301, 8000),
  });
  await expect(page.getByTestId("clip-error")).toContainText("longer than 5 minutes");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});
