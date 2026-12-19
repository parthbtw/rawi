// Group E: what Rawi keeps and shows without the speech model. The example
// story and its heritage words, a word's sheet and page, the Word passport
// and its stamps, the phrase of the day, and the example stall card with its
// QR side, its poster and the page a visitor lands on after a scan.
//
// The speech service is never reached: its calls are blocked in every take.
// Every take runs at the app's true speed and is neither cut nor retimed.
//   node e-saved.cjs <out dir> <scale> [take,take,...]
const { runTake } = require("./lib/take.cjs");
const { BASE } = require("./lib/phone.cjs");

const [OUT, SCALE = "2", ONLY = ""] = process.argv.slice(2);
const scale = Number(SCALE);
const only = new Set(ONLY.split(",").filter(Boolean));

const STORY = "heritage-2";
const CARD = "example-stall-dates";
const CARD_ADDRESS = `${BASE}/card/${CARD}`;

const playPill = (page) => page.getByTestId("play-button");
const cardPlay = (page) => page.getByRole("button", { name: /^(Play|Pause)$/ }).first();
const turnButton = (page) => page.locator("button[aria-pressed]").first();
const badge = (page) => page.getByTestId("passport-count").first();
const phrase = (page) => page.getByTestId("daily-word");

const untilAudio = (page, seconds, timeout = 40_000) =>
  page.waitForFunction((s) => [...document.querySelectorAll("audio")].some((a) => a.currentTime >= s), seconds, { timeout, polling: 50 });
const untilEnded = (page, timeout = 60_000) =>
  page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => a.ended), null, { timeout, polling: 100 });
const untilPlayable = (page) =>
  page.waitForFunction(() => document.querySelector('[data-testid="play-button"]')?.disabled === false, null, { timeout: 30_000, polling: 100 });

// Not recorded: the story played through once, as a listener would, so its
// three heritage words are in this browser's passport. Every step before a
// recording is a finger tap too: a mouse click would leave the browser's
// mouse where it clicked, and a link that later sits there makes the
// browser draw its own link bar in the corner of the page.
async function hearStory(ctx) {
  await ctx.goto(`/story/${STORY}`);
  await untilPlayable(ctx.page);
  await playPill(ctx.page).tap();
  await untilEnded(ctx.page);
  await ctx.sleep(1500);
}

// Not recorded: the example stall card played through once.
async function hearCard(ctx) {
  await ctx.goto(`/card/${CARD}`);
  await cardPlay(ctx.page).tap();
  await untilEnded(ctx.page);
  await ctx.sleep(3200);
}

// Not recorded: the phrase of the day added to the passport from Home.
async function addPhrase(ctx) {
  await ctx.goto("/home");
  const add = phrase(ctx.page).getByRole("button", { name: "Add to my passport" });
  await add.scrollIntoViewIfNeeded();
  await add.tap();
  await ctx.sleep(1500);
}

// A finger moves the page up by about `distance` CSS pixels.
async function scrollUp(ctx, distance, what, { x = 205, from = 690, ms = null } = {}) {
  await ctx.drag({ x, y: from }, { x: x + 3, y: from - distance }, ms ?? Math.round(700 + distance * 2.2), what);
}

// Finger scrolls on Home until the phrase of the day is well on screen.
async function toPhrase(ctx) {
  const top = async () => (await phrase(ctx.page).boundingBox()).y;
  for (let i = 0; i < 6; i += 1) {
    const before = await top();
    if (before < 520) break;
    await scrollUp(ctx, Math.min(440, before - 400), "a finger scrolls Home towards the phrase of the day");
    await ctx.sleep(500);
    if (Math.abs((await top()) - before) < 4) break; // the page has no more to give
  }
  ctx.mark("phrase_in_place", { top: Math.round(await top()) });
}

// Home, then a finger opens the example story from its row.
async function openStory(ctx) {
  await ctx.sleep(1000);
  await ctx.tap(ctx.page.locator(`a[href="/story/${STORY}"]`), "the example story's row on Home");
  await ctx.page.waitForURL(new RegExp(`/story/${STORY}$`), { timeout: 20_000 });
  await untilPlayable(ctx.page);
  await ctx.sleep(1700);
}

// The word sheet goes down under a finger that pulls its top edge. The pull
// starts beside the handle: the handle's own middle is a close button, and
// a pull that starts on it or on the text below does not move the sheet.
async function swipeSheetDown(ctx, what) {
  const box = await ctx.page.getByRole("dialog").last().boundingBox();
  const y = Math.round(box.y) + 10;
  await ctx.drag({ x: 118, y }, { x: 121, y: y + 480 }, 430, what, { ease: false });
}

async function openCardByAddress(ctx) {
  await ctx.sleep(600);
  ctx.mark("open_address", { address: CARD_ADDRESS, how: "The address is opened as a scan of the card's QR code opens it. No tap." });
  await ctx.page.goto(CARD_ADDRESS, { waitUntil: "load" });
  await cardPlay(ctx.page).waitFor({ timeout: 20_000 });
  ctx.mark("card_on_screen");
}

const home = async (ctx) => {
  await ctx.goto("/home", { waitUntil: "load" });
  await ctx.sleep(1500);
};

const TAKES = {
  "story-word-sheet": {
    shows:
      "Home, a finger opens the example story (computer voice, saved captions), taps Play, the first caption arrives and the heritage word bisht lights up and flies to the passport count, the finger pauses the story after the first line and taps the word, its sheet opens, then the sheet is pulled down by its top edge.",
    setup: home,
    action: async (ctx) => {
      const { page } = ctx;
      await openStory(ctx);
      await ctx.tap(playPill(page), "Play");
      await untilAudio(page, 2.6);
      await ctx.tap(playPill(page), "Pause");
      await ctx.sleep(800);
      await ctx.tap(page.locator('li[data-line="0"] [data-term-id="bisht"]'), "the heritage word bisht in the first caption");
      await page.getByTestId("term-card").waitFor({ timeout: 10_000 });
      await ctx.sleep(5200);
      await swipeSheetDown(ctx, "the word sheet pulled down by its top edge");
      await ctx.sleep(1800);
    },
  },
  // The same take carried on into the passport: only bisht has been heard on
  // this phone, so the count is 1 and one stamp presses in.
  "story-sheet-to-passport": {
    shows:
      "Home, a finger opens the example story (computer voice, saved captions), taps Play, the first caption arrives and the heritage word bisht lights up and flies to the passport count (0 to 1), the finger pauses the story after the first line and taps the word, its sheet opens and is pulled down by its top edge, then the finger taps the passport count: the Word passport opens, its number rolls to 1 and the one stamp presses in. One unbroken take.",
    setup: home,
    action: async (ctx) => {
      const { page } = ctx;
      await openStory(ctx);
      await ctx.tap(playPill(page), "Play");
      await untilAudio(page, 2.6);
      await ctx.tap(playPill(page), "Pause");
      await ctx.sleep(800);
      await ctx.tap(page.locator('li[data-line="0"] [data-term-id="bisht"]'), "the heritage word bisht in the first caption");
      await page.getByTestId("term-card").waitFor({ timeout: 10_000 });
      await ctx.sleep(5000);
      await swipeSheetDown(ctx, "the word sheet pulled down by its top edge");
      await page.getByTestId("term-card").waitFor({ state: "detached", timeout: 10_000 }).catch(() => ctx.mark("sheet_still_open"));
      await ctx.sleep(1000);
      await ctx.tap(badge(page), "the passport count on the story");
      await page.waitForURL(/\/passport$/, { timeout: 20_000 });
      await ctx.sleep(5200);
    },
  },
  "story-word-sheet-playing": {
    shows:
      "The same as story-word-sheet without the pause: the word is tapped while the story plays on, so the second and third lines are spoken with the sheet open and their heritage words are collected behind it. The sheet is pulled down during the third line and the take ends after the story does.",
    setup: home,
    action: async (ctx) => {
      const { page } = ctx;
      await openStory(ctx);
      await ctx.tap(playPill(page), "Play");
      await untilAudio(page, 2.6);
      await ctx.tap(page.locator('li[data-line="0"] [data-term-id="bisht"]'), "the heritage word bisht in the first caption");
      await page.getByTestId("term-card").waitFor({ timeout: 10_000 });
      await ctx.sleep(4600);
      await swipeSheetDown(ctx, "the word sheet pulled down by its top edge");
      await untilEnded(page);
      await ctx.sleep(1800);
    },
  },
  "story-to-passport": {
    shows:
      "Home, a finger opens the example story and taps Play, the whole story plays (10 s): each of its three heritage words lights up and flies to the passport count. Then the finger taps the count, the Word passport opens, its number rolls to 3 and the three new stamps press in. A slow finger scroll through the passport follows.",
    setup: home,
    action: async (ctx) => {
      const { page } = ctx;
      await openStory(ctx);
      await ctx.tap(playPill(page), "Play");
      await untilEnded(page);
      await ctx.sleep(1500);
      await ctx.tap(badge(page), "the passport count on the story");
      await page.waitForURL(/\/passport$/, { timeout: 20_000 });
      await ctx.sleep(4500);
      await scrollUp(ctx, 300, "a finger scrolls the passport");
      await ctx.sleep(2500);
    },
  },
  "passport-stamps": {
    shows:
      "The example story after it has played (not recorded: it was played through once in this browser). A finger taps the passport count, the Word passport opens, its number rolls to 3 and the three new stamps press in. A slow finger scroll through the passport follows.",
    setup: async (ctx) => {
      await hearStory(ctx);
    },
    action: async (ctx) => {
      const { page } = ctx;
      await ctx.sleep(1200);
      await ctx.tap(badge(page), "the passport count on the story");
      await page.waitForURL(/\/passport$/, { timeout: 20_000 });
      await ctx.sleep(5000);
      await scrollUp(ctx, 300, "a finger scrolls the passport");
      await ctx.sleep(2500);
    },
  },
  "word-page-bisht": {
    shows:
      "The word page of bisht, opened by its address (/word/bisht) from the story page after the story has played (not recorded), so its last row says the word was heard on this phone. No tap opens this page: in the app a word page opens from the phrase of the day, and a tap on a word in a story opens the same content as a sheet.",
    setup: async (ctx) => {
      await hearStory(ctx);
    },
    action: async (ctx) => {
      await ctx.sleep(1000);
      ctx.mark("open_address", { address: `${BASE}/word/bisht`, how: "Opened by its address. No tap." });
      await ctx.page.goto(`${BASE}/word/bisht`, { waitUntil: "load" });
      await ctx.page.getByTestId("term-card").waitFor({ timeout: 20_000 });
      await ctx.sleep(4500);
    },
  },
  "home-phrase-word-page": {
    shows:
      "Home after the example story has played (not recorded), so the passport count is 3. A finger scrolls down to the phrase of the day under the stories, rests, then taps its row and the word's own page opens.",
    setup: async (ctx) => {
      await hearStory(ctx);
      await home(ctx);
    },
    action: async (ctx) => {
      const { page } = ctx;
      await ctx.sleep(1200);
      await toPhrase(ctx);
      await ctx.sleep(2600);
      await ctx.tap(phrase(page).locator("a").first(), "the phrase of the day's row");
      await page.waitForURL(/\/word\//, { timeout: 20_000 });
      await ctx.sleep(4500);
    },
    extra: (result) => ({ phrase_of_the_day_note: "The phrase of the day changes every day in the UAE. This is the one of the day the take was recorded (see recorded_utc)." }),
  },
  "home-phrase-add": {
    shows:
      "Home after the example story has played (not recorded). A finger scrolls down to the phrase of the day, taps Add to my passport, then scrolls back to the top, where the passport count has grown by one.",
    setup: async (ctx) => {
      await hearStory(ctx);
      await home(ctx);
    },
    action: async (ctx) => {
      const { page } = ctx;
      await ctx.sleep(1200);
      await toPhrase(ctx);
      await ctx.sleep(1500);
      await ctx.tap(phrase(page).getByRole("button", { name: "Add to my passport" }), "Add to my passport");
      await ctx.sleep(3000);
      for (let i = 0; i < 4 && (await page.evaluate(() => window.scrollY)) > 2; i += 1) {
        await ctx.drag({ x: 205, y: 250 }, { x: 208, y: 700 }, 1300, "a finger scrolls Home back to the top");
        await ctx.sleep(500);
      }
      await ctx.sleep(2200);
    },
    extra: () => ({ phrase_of_the_day_note: "The phrase of the day changes every day in the UAE. This is the one of the day the take was recorded (see recorded_utc)." }),
  },
  "passport-more-words": {
    shows:
      "Home with a fuller passport. Not recorded, in this browser before the take: the example story and the example stall card were each played through once and the phrase of the day was added. A finger taps the passport count on Home, the Word passport opens, its number rolls up and the new stamps press in one after another. A slow finger scroll through the whole passport follows.",
    setup: async (ctx) => {
      await hearStory(ctx);
      await hearCard(ctx);
      await addPhrase(ctx);
      await home(ctx);
    },
    action: async (ctx) => {
      const { page } = ctx;
      await ctx.sleep(1200);
      await ctx.tap(badge(page), "the passport count on Home");
      await page.waitForURL(/\/passport$/, { timeout: 20_000 });
      await ctx.sleep(5500);
      for (let i = 0; i < 3; i += 1) {
        await scrollUp(ctx, 400, "a finger scrolls the passport");
        await ctx.sleep(1500);
      }
      await ctx.sleep(1500);
    },
  },
  "card-stall-open-turn": {
    blankStart: true,
    shows:
      "The example stall card (a made up stall, computer voice) opening from its public address in a browser that has never opened Rawi. A finger rests on the card twice and it leans towards the finger, then a slow finger drag across it, then the finger turns the card over to its QR code and back.",
    setup: async () => {},
    action: async (ctx) => {
      const { page } = ctx;
      await openCardByAddress(ctx);
      await ctx.sleep(2600);
      await ctx.press(112, 255, 420, "a finger rests on the card's upper left");
      await ctx.sleep(1100);
      await ctx.press(282, 430, 420, "a finger rests on the card's lower right");
      await ctx.sleep(1100);
      await ctx.drag({ x: 118, y: 335 }, { x: 282, y: 322 }, 1900, "a slow finger drag across the card");
      await ctx.sleep(1500);
      await ctx.tap(turnButton(page), "the card's turn button: to the QR code");
      await ctx.sleep(4200);
      await ctx.tap(turnButton(page), "the card's turn button: back to the front");
      await ctx.sleep(2800);
    },
  },
  "card-stall-poster": {
    blankStart: true,
    shows:
      "The example stall card opening from its public address, a finger opens its menu and taps Print the poster, the poster page opens (the Print button is never tapped), and a slow finger scroll shows the whole poster.",
    setup: async () => {},
    action: async (ctx) => {
      const { page } = ctx;
      await openCardByAddress(ctx);
      await ctx.sleep(2200);
      await ctx.tap(page.getByRole("button", { name: "More", exact: true }).first(), "the card's menu");
      const poster = page.getByRole("link", { name: "Print the poster" }).first();
      await poster.waitFor({ timeout: 10_000 });
      await ctx.sleep(1700);
      await ctx.tap(poster, "Print the poster");
      await page.waitForURL(/\/cards\/print/, { timeout: 20_000 });
      await ctx.sleep(3800);
      for (let i = 0; i < 3; i += 1) {
        const before = await page.evaluate(() => window.scrollY);
        await scrollUp(ctx, 330, "a finger scrolls the poster page");
        await ctx.sleep(1400);
        if (Math.abs((await page.evaluate(() => window.scrollY)) - before) < 4) break;
      }
      await ctx.sleep(2500);
    },
  },
  "card-stall-visitor": {
    blankStart: true,
    shows:
      "What a visitor sees after scanning the stall's QR code: the example stall card opens from its public address in a browser that has never opened Rawi, in English. A finger taps play, scrolls down to the captions while the computer voice speaks, and each Arabic line with its hand written English line is marked in turn until the voice ends. A slow finger scroll through the rest of the page follows.",
    setup: async () => {},
    action: async (ctx) => {
      const { page } = ctx;
      await openCardByAddress(ctx);
      await ctx.sleep(2400);
      await ctx.tap(cardPlay(page), "play");
      await untilAudio(page, 1.6);
      // Down to the captions: the first line is still being spoken.
      const lines = page.locator("#card-lines");
      for (let i = 0; i < 4; i += 1) {
        const top = (await lines.boundingBox()).y;
        if (top < 330) break;
        await scrollUp(ctx, Math.min(450, top - 190), "a finger scrolls down to the captions", { ms: 1000 });
        await ctx.sleep(250);
      }
      ctx.mark("captions_in_place", { top: Math.round((await lines.boundingBox()).y) });
      await untilEnded(page);
      await ctx.sleep(3500);
      for (let i = 0; i < 2; i += 1) {
        await scrollUp(ctx, 380, "a finger scrolls on through the page");
        await ctx.sleep(1500);
      }
      await ctx.sleep(2000);
    },
  },

  // The same visit, with the finger placed so that every line is clear of the
  // "New in your passport" note while it is spoken, and one more finger scroll
  // as the third line ends, so the fourth line is read on screen too.
  "card-stall-visitor-lines": {
    blankStart: true,
    shows:
      "What a visitor sees after scanning the stall's QR code: the example stall card opens from its public address in a browser that has never opened Rawi, in English. A finger taps play and scrolls down to the captions while the computer voice speaks the first line. Each Arabic line with its hand written English line is marked in turn. As the third line ends the finger scrolls on, and the fourth line is read on screen until the voice ends.",
    setup: async () => {},
    action: async (ctx) => {
      const { page } = ctx;
      await openCardByAddress(ctx);
      await ctx.sleep(2400);
      await ctx.tap(cardPlay(page), "play");
      await untilAudio(page, 1.6);
      const lines = page.locator("#card-lines");
      // Two equal finger scrolls bring the captions' heading to about 86 px:
      // the first three lines then sit above the place where the note appears.
      // The browser keeps the first 16 px of a drag for itself.
      const first = (await lines.boundingBox()).y;
      const each = Math.round((first - 86) / 2) + 16;
      for (let i = 0; i < 2; i += 1) {
        await scrollUp(ctx, each, "a finger scrolls down to the captions", { from: 730, ms: 1000 });
        await ctx.sleep(250);
      }
      ctx.mark("captions_in_place", { top: Math.round((await lines.boundingBox()).y) });
      // The third line ends at 9.77 s of the voice, the fourth starts at 10.22 s.
      await untilAudio(page, 9.6);
      await scrollUp(ctx, 306, "a finger scrolls on to the fourth line", { from: 700, ms: 900 });
      ctx.mark("fourth_line_in_place", { top: Math.round((await lines.boundingBox()).y) });
      await untilEnded(page);
      await ctx.sleep(3000);
    },
  },
};

(async () => {
  const done = [];
  for (const [name, take] of Object.entries(TAKES)) {
    if (only.size && !only.has(name)) continue;
    const id = `e-${name}-en-${scale}x`;
    try {
      const result = await runTake({
        id,
        outDir: OUT,
        scale,
        speech: "blocked",
        shows: take.shows,
        setup: take.setup,
        action: take.action,
        blankStart: Boolean(take.blankStart),
        keepRaw: true,
        pre: scale === 3 ? 1300 : 400,
        post: 600,
        extra: (res, out) => ({
          sounds: res.events.filter((e) => e.type === "sound" && e.what !== "position"),
          ...(take.extra ? take.extra(res, out) : {}),
        }),
      });
      const brief = result.events
        .filter((e) => !(e.type === "sound" && e.what === "position") && e.type !== "active_line")
        .map((e) => `${e.t} ${e.type}${e.what ? " " + e.what : ""}${e.to ? " " + e.to : ""}${e.value ? " " + e.value : ""}${e.text ? " " + String(e.text).slice(0, 40) : ""}`);
      console.log(id, JSON.stringify({ frames: result.frames, seconds: result.seconds, new_fps: result.measured_new_frames_per_second, repeats: result.repeated_frames_in_motion, mse: result.display_matches_page_mse, link_bar: result.browser_link_bar ? result.browser_link_bar.seen : null, blocked: result.blocked.length, console: result.console.length }));
      console.log(brief.join("\n"));
      done.push(id);
    } catch (error) {
      console.error("FAILED", id, error);
    }
  }
  console.log("done", done.join(" "));
})();
