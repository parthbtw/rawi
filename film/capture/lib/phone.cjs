// Shared set-up for every capture of the live app for the launch film:
// Chromium as a phone (390 by 844 CSS pixels, 3 device pixels per CSS pixel,
// touch on, an iPhone's safe areas), the app's own language switch, and the
// rule that nothing reaches the speech service unless a capture is meant to.
//
// Nothing here changes what a screen shows: no injected styles, no edited
// DOM, no stored values written by hand.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const BASE = (process.env.BASE || "https://rawi-captions.vercel.app").replace(/\/+$/, "");
const PHONE = { width: 390, height: 844 };
const SAFE_AREA = { top: 47, bottom: 34, left: 0, right: 0 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function proxy() {
  const local = /^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
  return local || !process.env.HTTPS_PROXY ? undefined : { server: process.env.HTTPS_PROXY };
}

// mic: a WAV file played once into the fake microphone (never looped).
async function launch({ mic = null, args = [], headless = true, executablePath } = {}) {
  const all = ["--autoplay-policy=no-user-gesture-required", ...args];
  if (mic) {
    all.push(
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.resolve(mic)}%noloop`,
    );
  }
  return chromium.launch({ headless, args: all, proxy: proxy(), executablePath });
}

// What a capture may reach. "blocked": the speech service and OpenAI are
// never reached and nothing is written through the app's API. "hang": the
// same, but calls to the speech service wait without an answer, so a page
// shows its waking state. "live": everything goes through (a speech wake).
async function guard(context, speech, log) {
  if (speech === "live") return;
  await context.route(
    (url) => url.host.endsWith("modal.run") || url.host.includes("openai"),
    async (route) => {
      log?.({ type: "blocked", url: route.request().url().replace(/\?.*$/, ""), how: speech });
      if (speech === "hang") return; // never answered
      await route.abort();
    },
  );
  await context.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const method = route.request().method();
      if (method === "GET" || method === "HEAD") return route.continue();
      log?.({ type: "blocked", url: route.request().url().replace(/\?.*$/, ""), method });
      await route.abort();
    },
  );
}

async function newPhone(browser, { scale = 3, speech = "blocked", locale = "en-US", log, mic = false, viewport = PHONE, mobile = true, safeArea = SAFE_AREA } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale,
    timezoneId: "Asia/Dubai",
  });
  await guard(context, speech, log);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (safeArea) await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: safeArea });
  if (mic) {
    // A phone that has used Rawi before: the microphone is allowed and the
    // screen may be kept on. Granting only the microphone would refuse
    // everything else for the site.
    const session = await browser.newBrowserCDPSession();
    const { targetInfo } = await cdp.send("Target.getTargetInfo");
    await session.send("Browser.grantPermissions", { origin: BASE, browserContextId: targetInfo.browserContextId, permissions: ["audioCapture", "wakeLockScreen"] });
    await session.detach().catch(() => {});
  }
  return { context, page, cdp };
}

// A finger tap at a point, as touch events, with the time and place logged.
async function tapAt(page, x, y, events, clock, what) {
  events?.push({ t: clock ? clock() : null, type: "tap", x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, what });
  await page.touchscreen.tap(x, y);
}

// The middle of an element, in CSS pixels, after scrolling it into view.
async function centre(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box for " + locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function tap(page, locator, events, clock, what) {
  const { x, y } = await centre(locator);
  await tapAt(page, x, y, events, clock, what);
  return { x, y };
}

// Arabic comes from the app's own switch, never from a stored value.
async function switchLanguage(page, to) {
  const current = await page.locator("html").getAttribute("lang");
  if (current === to) return false;
  const name = to === "ar" ? /العربية|Arabic/ : /English|الإنجليزية/;
  const control = page.getByRole("button", { name }).or(page.getByRole("link", { name })).or(page.getByRole("radio", { name }));
  await control.first().click();
  await page.waitForFunction((lang) => document.documentElement.lang === lang, to, { timeout: 15_000 });
  return true;
}

async function settle(page, ms = 900) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await sleep(ms);
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

module.exports = { BASE, PHONE, SAFE_AREA, sleep, launch, newPhone, guard, tapAt, tap, centre, switchLanguage, settle, writeJson };
