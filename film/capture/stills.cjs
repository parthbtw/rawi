// Group A: still pictures of every screen of the live app, as a phone, with
// the speech service and OpenAI blocked. Words reach the Word passport only
// by playing saved stories and cards and by the app's own "Add" button.
//
//   node stills.cjs <out dir> <en|ar> [steps]
//
// steps: names of steps to take again, separated by commas (for example
// more,results,majlis). Their pictures replace the older ones and are
// listed in stills-again.json.
const fs = require("node:fs");
const path = require("node:path");
const { BASE, launch, newPhone, tap, switchLanguage, settle, sleep, writeJson } = require("./lib/phone.cjs");

const [OUT, LANG = "en", STEPS = ""] = process.argv.slice(2);
const ONLY = STEPS ? new Set(STEPS.split(",")) : null;
const LIST = ONLY ? "stills-again.json" : "stills.json";
if (!OUT) {
  console.error("usage: node stills.cjs <out dir> <en|ar>");
  process.exit(2);
}
const web = path.resolve(__dirname, "../../apps/web");
const T = LANG === "ar" ? require(`${web}/i18n/strings.ar.ts`).ar : require(`${web}/i18n/strings.en.ts`).en;
const dir = path.join(OUT, LANG);
fs.mkdirSync(dir, { recursive: true });

const entries = [];
const problems = [];
const blocked = [];

(async () => {
  const browser = await launch();
  const version = browser.version();

  async function open(speech) {
    const phone = await newPhone(browser, { scale: 3, speech, log: (e) => blocked.push(e) });
    phone.page.on("pageerror", (e) => problems.push(`page error: ${e.message.slice(0, 200)}`));
    if (LANG === "ar") {
      // The app's own switch on More, as a visitor would.
      await phone.page.goto(`${BASE}/more`, { waitUntil: "networkidle" });
      await settle(phone.page, 800);
      await phone.page.locator('button[role="radio"][lang="ar"]').first().click();
      await phone.page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
      await settle(phone.page, 600);
    }
    return phone;
  }

  let { page, context } = await open("blocked");
  let speechNow = "blocked";

  const shot = async (id, what, extra = {}) => {
    const file = path.join(dir, `${id}.png`);
    await page.screenshot({ path: file, animations: "allow", caret: "initial" });
    const url = new URL(page.url());
    entries.push({
      id: `still-${LANG}-${id}`,
      file: `stills/${LANG}/${id}.png`,
      kind: "still",
      method: "screenshot",
      page: url.origin + url.pathname + url.search,
      language: LANG,
      shows: what,
      taken_utc: new Date().toISOString(),
      speech_service: speechNow === "live" ? "live" : speechNow === "hang" ? "blocked (calls left unanswered)" : "blocked",
      scroll_y: await page.evaluate(() => Math.round(window.scrollY)),
      passport_words: await page.evaluate(() => {
        try {
          return JSON.parse(localStorage.getItem("rawi.passport.v1") || "{}").words?.length ?? 0;
        } catch {
          return null;
        }
      }),
      ...extra,
    });
    console.log("shot", LANG, id);
  };
  const step = async (name, fn) => {
    if (ONLY && !ONLY.has(name)) return;
    try {
      await fn();
    } catch (error) {
      problems.push(`${name}: ${String(error.message || error).split("\n")[0].slice(0, 300)}`);
      console.log("PROBLEM", name, String(error.message || error).split("\n")[0].slice(0, 300));
    }
  };
  const go = async (p) => {
    await page.goto(BASE + p, { waitUntil: "networkidle" });
    await settle(page, 1300);
  };
  const scrollTo = async (y) => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await sleep(700);
  };
  const scrollToEl = async (locator, margin = 110) => {
    const y = await locator.first().evaluate((el, m) => Math.max(0, el.getBoundingClientRect().top + window.scrollY - m), margin);
    await scrollTo(y);
  };
  // Top, then one picture per 620 px, then the end.
  const series = async (id, what) => {
    await scrollTo(0);
    await shot(id, `${what}, top`);
    const total = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    let n = 1;
    for (let y = 620; y < total - 80; y += 620) {
      await scrollTo(y);
      await shot(`${id}-scroll-${n}`, `${what}, scrolled ${y} px down`);
      n += 1;
    }
    if (total > 40) {
      await scrollTo(total);
      await shot(`${id}-end`, `${what}, scrolled to the end`);
    }
    await scrollTo(0);
  };

  // 1. Welcome.
  await step("welcome", async () => {
    await go("/");
    await shot("welcome", "Welcome, the first screen");
    await page.getByRole("button", { name: T.menu?.open ?? /menu|القائمة/i }).first().click();
    await sleep(1200);
    await shot("welcome-menu", "Welcome with the menu open");
    await page.keyboard.press("Escape");
  });

  // 2. Home: top, each tab, the phrase of the day.
  await step("home", async () => {
    await go("/home");
    await shot("home-top", "Home as it opens (Stories tab), passport empty");
    for (const tab of ["words", "places", "stories"]) {
      await page.locator(`#home-${tab}`).click();
      await sleep(1300);
      await series(`home-tab-${tab}`, `Home, ${tab} tab`);
    }
    await page.locator("#home-stories").click();
    await sleep(800);
    await scrollToEl(page.getByTestId("daily-word"), 420);
    await shot("home-phrase-of-the-day", "Home scrolled to the phrase of the day, under the stories");
    await scrollTo(0);
  });

  // 3. Clip, Search, More, Results, Majlis entry.
  await step("clip", async () => {
    await go("/clip");
    await series("clip", "Clip: your own clip and the saved stories");
  });
  await step("search", async () => {
    await go("/search");
    await shot("search-empty", "Search before anything is typed");
    const box = page.locator('input[type="search"]').first();
    await box.click();
    await page.keyboard.type("bisht", { delay: 60 });
    await sleep(1500);
    await shot("search-bisht", 'Search with the heritage word "bisht" typed');
    await box.fill("");
    await page.keyboard.type("\u0628\u0634\u062A", { delay: 60 });
    await sleep(1500);
    await shot("search-bisht-arabic", "Search with the heritage word typed in Arabic letters, as the glossary writes it");
    await box.fill("");
    await page.keyboard.type("Liwa", { delay: 60 });
    await sleep(1500);
    await shot("search-liwa", 'Search with the place "Liwa" typed');
  });
  await step("more", async () => {
    await go("/more");
    await series("more", "More: app language, reading language, text size, other screens");
  });
  await step("results", async () => {
    await go("/results");
    await series("results-mixat", "Results, Mixat tab");
    for (const [index, tab] of [[1, "casablanca"], [2, "heritage"]]) {
      await page.getByRole("tab").nth(index).click();
      await sleep(1500);
      await shot(`results-${tab}`, `Results, ${tab} tab, top`);
      await scrollTo(330);
      await shot(`results-${tab}-chart`, `Results, ${tab} tab, the chart`);
      await scrollTo(0);
    }
  });
  await step("majlis", async () => {
    await go("/majlis");
    await shot("majlis", "Majlis entry: Join a Majlis and Start a Majlis");
    await go("/majlis/join");
    await shot("majlis-join", "Join a Majlis: the code keypad and the reading language");
    await go("/majlis/new");
    await shot("majlis-new", "Start a Majlis, before anything is started");
  });

  // 4. The passport while empty, the word page, then the example story.
  await step("passport-empty", async () => {
    await go("/passport");
    await series("passport-empty", "Word passport with no words yet");
  });
  await step("word", async () => {
    await go("/word/bisht");
    await series("word-bisht", "The word page of bisht");
  });
  await step("story", async () => {
    await go("/story/heritage-2");
    await shot("story-heritage-2-start", "The example story (computer voice) before Play");
    const play = page.getByTestId("play-button");
    await play.waitFor({ timeout: 20_000 });
    const time = () => page.evaluate(() => document.querySelector("audio")?.currentTime ?? -1);
    await play.click();
    // A burst while the first line arrives, so the lit word is caught.
    for (let i = 0; i < 9; i += 1) {
      const before = await time();
      await shot(`story-heritage-2-playing-${String(i).padStart(2, "0")}`, `The example story playing, audio at about ${before.toFixed(2)} s: the first line arrives and the heritage word bisht lights up, then flies to the passport`, { audio_time_before: before, audio_time_after: await time() });
    }
    await page.waitForFunction(() => (document.querySelector("audio")?.currentTime ?? 0) > 4.4, null, { timeout: 30_000 });
    await shot("story-heritage-2-line-2", "The example story, second line being spoken");
    await page.waitForFunction(() => (document.querySelector("audio")?.currentTime ?? 0) > 8.0, null, { timeout: 30_000 });
    await shot("story-heritage-2-line-3", "The example story, third line being spoken");
    await page.waitForFunction(() => document.querySelector("audio")?.ended === true, null, { timeout: 30_000 });
    await sleep(1500);
    await shot("story-heritage-2-ended", "The example story after it has played: three heritage words collected");
    await scrollTo(0);
    await shot("story-heritage-2-ended-top", "The example story after it has played, top of the page");
    // A tap on the underlined word opens its sheet.
    const word = page.locator('li[data-line="0"] [data-term-id="bisht"]').first();
    await word.scrollIntoViewIfNeeded();
    await sleep(500);
    await word.click();
    await sleep(1600);
    await shot("story-word-sheet-bisht", "The example story with the word sheet of bisht open");
    await page.keyboard.press("Escape");
    await sleep(800);
  });
  await step("passport-3", async () => {
    await go("/passport");
    await sleep(2500);
    await series("passport-3-words", "Word passport with the three words of the example story");
  });

  // 5. The two example cards: front, QR side, info, lines, menu, poster.
  const card = async (id, name, hasPoster) => {
    await go(`/card/${id}`);
    await shot(`${name}-front`, `Example card ${id}: the front`);
    const flip = page.locator("button[aria-pressed]").first();
    await flip.click();
    await sleep(1800);
    await shot(`${name}-qr`, `Example card ${id}: turned over to its QR code`);
    await flip.click();
    await sleep(1800);
    await series(`${name}-page`, `Example card ${id}: the whole page (info, captions with English, heritage words)`);
    // Play it through, so its heritage words reach the passport as heard.
    await scrollTo(0);
    await page.getByRole("button", { name: T.voiceCard.play, exact: true }).first().click();
    await sleep(2500);
    await shot(`${name}-playing`, `Example card ${id}: playing`);
    await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => a.ended), null, { timeout: 40_000 }).catch(() => problems.push(`${name}: audio did not end`));
    await sleep(1500);
    await shot(`${name}-played`, `Example card ${id}: after it has played`);
    await page.getByRole("button", { name: T.menu?.more ?? /^More$|المزيد/ }).first().click();
    await sleep(1400);
    await shot(`${name}-menu`, `Example card ${id}: its menu`);
    const print = page.getByRole("link", { name: hasPoster ? T.voiceCard.printPoster : T.voiceCard.printCards }).first();
    if (await print.count()) {
      const href = await print.getAttribute("href");
      await page.keyboard.press("Escape");
      await go(href);
      await series(`${name}-${hasPoster ? "poster" : "print-cards"}`, `Example card ${id}: the printable ${hasPoster ? "poster" : "cards"} page (${href})`);
    } else {
      problems.push(`${name}: no print link in the menu`);
      await page.keyboard.press("Escape");
    }
  };
  await step("card-stall", () => card("example-stall-dates", "card-stall", true));
  await step("card-voice", () => card("example-heritage-2", "card-voice", false));

  // 6. The phrase of the day into the passport, then the fuller passport.
  await step("phrase", async () => {
    await go("/home");
    await shot("home-top-with-words", "Home after stories and cards were played: the passport count has grown");
    await scrollToEl(page.getByTestId("daily-word"), 420);
    const add = page.getByRole("button", { name: T.daily.add }).first();
    if (await add.count()) {
      await add.click();
      await sleep(2200);
      await shot("home-phrase-added", "Home, the phrase of the day after Add to my passport");
    } else {
      await shot("home-phrase-already", "Home, the phrase of the day (already in the passport)");
    }
  });
  await step("passport-more", async () => {
    await go("/passport");
    await sleep(2500);
    await series("passport-more-words", "Word passport with the words of the example story, the example stall card and the phrase of the day");
    const first = page.locator('[aria-labelledby="passport-words-title"] button, [aria-labelledby="passport-words-title"] a').first();
    if (await first.count()) {
      await first.scrollIntoViewIfNeeded();
      await first.click();
      await sleep(1600);
      await shot("passport-word-sheet", "Word passport with one word opened");
      await page.keyboard.press("Escape");
    }
  });

  // 7. The card maker's first step. Later steps need a recording captioned
  // by the speech model, so they are filmed in the live session.
  await step("maker", async () => {
    await go("/card/new");
    await series("maker-record-person", "Make a Voice card, first step, as it opens (speech service blocked, so its notice may show)");
    const stall = page.getByRole("radio", { name: T.voiceCard.kindStall }).or(page.getByRole("button", { name: T.voiceCard.kindStall })).or(page.getByText(T.voiceCard.kindStall, { exact: true }));
    await stall.first().click();
    await sleep(1200);
    await series("maker-record-stall", "Make a Voice card, first step, with the stall kind chosen");
  });

  // 8. Listen with the speech service not answering: its waking state.
  await step("listen-blocked", async () => {
    await go("/listen");
    await sleep(1500);
    await shot("listen-speech-blocked", "Listen before Start with the speech service blocked: the app says it cannot reach it");
  });
  await context.close();
  await step("listen-waking", async () => {
    ({ page, context } = await open("hang"));
    speechNow = "hang";
    await page.goto(`${BASE}/listen`, { waitUntil: "load" });
    await settle(page, 400);
    await shot("listen-waking-early", "Listen before Start while the speech model is asked to wake (its call is left unanswered here), within the first second");
    await sleep(2500);
    await shot("listen-waking", "Listen before Start while the speech model wakes: the waking notice");
    await context.close();
  });

  writeJson(path.join(dir, LIST), { browser: version, base: BASE, language: LANG, entries, problems, blocked });
  console.log(JSON.stringify({ LANG, shots: entries.length, problems, blocked: blocked.length }, null, 1));
  await browser.close();
})().catch((error) => {
  console.error("FAILED", error);
  writeJson(path.join(dir, LIST), { failed: String(error), entries, problems, blocked });
  process.exit(1);
});
