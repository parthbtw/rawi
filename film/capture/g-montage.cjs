// Group G: short pieces for the film's montage. Home and its tabs, the
// Stories list under a finger, Search typed letter by letter, a saved Mixat
// sample playing from Clip, More, and the app's language switch.
//
// The speech service is never reached: its calls are blocked (or, on Clip,
// left unanswered, so the page shows what a visitor sees while the model is
// asleep). Every take runs at the app's true speed, with finger taps only.
//   node g-montage.cjs <out dir> <scale> [take,take,...]
const { runTake } = require("./lib/take.cjs");
const { fingers } = require("./lib/fingers.cjs");

const [OUT, SCALE = "2", ONLY = ""] = process.argv.slice(2);
const scale = Number(SCALE);
const only = new Set(ONLY.split(",").filter(Boolean));

const SAMPLE = process.env.G_SAMPLE || "mixat-test-00767";

const untilAudio = (page, seconds, timeout = 40_000) =>
  page.waitForFunction((s) => [...document.querySelectorAll("audio")].some((a) => a.currentTime >= s), seconds, { timeout, polling: 50 });
const untilPlayable = (page) =>
  page.waitForFunction(() => document.querySelector('[data-testid="play-button"]')?.disabled === false, null, { timeout: 30_000, polling: 100 });

const finger = (ctx) => fingers({ page: ctx.page, cdp: ctx.cdp, mark: ctx.mark });
// The first link to an address that is wholly on screen, so a finger never
// taps outside the screen. Says whether it sits in the floating pill.
async function onScreenLink(page, href) {
  const links = page.locator(`a[href="${href}"]`);
  const count = await links.count();
  for (let i = 0; i < count; i += 1) {
    const link = links.nth(i);
    const box = await link.boundingBox();
    if (!box || box.width < 4 || box.height < 4) continue;
    if (box.y >= 0 && box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390) {
      const inPill = await link.evaluate((a) => Boolean(a.closest("nav")));
      return { link, inPill };
    }
  }
  throw new Error(`no link to ${href} is on screen`);
}
const home = async (ctx) => {
  await ctx.goto("/home", { waitUntil: "load" });
  await ctx.sleep(1500);
};

const TAKES = {
  "clip-saved-sample": {
    id: "g-clip-saved-sample-en",
    speech: "hang",
    shows: `Clip: a finger scrolls to the saved stories and taps a real Mixat sample (${SAMPLE}). The story opens, a finger taps Play, and the saved captions run with the sample's sound. The speech model is not used: these captions were written before and are kept by the app.`,
    setup: async (ctx) => {
      await ctx.goto("/clip", { waitUntil: "load" });
      await ctx.sleep(1500);
    },
    action: async (ctx) => {
      const row = ctx.page.locator(`a[href="/story/${SAMPLE}"]`);
      await ctx.sleep(900);
      await finger(ctx).bring(row, 520, "a finger scrolls Clip to the saved stories");
      await ctx.sleep(900);
      await ctx.tap(row, `the saved sample's row (${SAMPLE})`);
      await ctx.page.waitForURL(new RegExp(`/story/${SAMPLE}$`), { timeout: 20_000 });
      await untilPlayable(ctx.page);
      await ctx.sleep(1300);
      await ctx.tap(ctx.page.getByTestId("play-button"), "Play");
      await untilAudio(ctx.page, Number(process.env.G_SAMPLE_SECONDS ?? "8"));
      await ctx.sleep(300);
    },
  },
  "home-stories-scroll": {
    id: "g-home-stories-scroll-en",
    shows: "Home on the Stories tab: a finger scrolls the list of stories up, twice.",
    setup: home,
    action: async (ctx) => {
      await ctx.sleep(1000);
      await finger(ctx).scrollUp(300, "a finger scrolls the stories up");
      await ctx.sleep(800);
      await finger(ctx).scrollUp(280, "a finger scrolls the stories up again");
      await ctx.sleep(1500);
    },
  },
  "search-liwa": {
    id: "g-search-typed-liwa-en",
    shows: 'Search: a finger taps the field and "liwa" is typed letter by letter; what Rawi keeps about Liwa appears as the letters come.',
    setup: async (ctx) => {
      await ctx.goto("/search", { waitUntil: "load" });
      await ctx.sleep(1500);
    },
    action: async (ctx) => {
      await ctx.sleep(800);
      await ctx.tap(ctx.page.locator('input[type="search"]').first(), "the search field");
      await ctx.sleep(500);
      await ctx.type("liwa", "the place Liwa", 260);
      await ctx.sleep(2600);
    },
    extra: { typing: "Text is typed one key at a time into the focused field. This browser has no on-screen keyboard, so none is shown." },
  },
  "search-bisht": {
    id: "g-search-typed-bisht-en",
    shows: 'Search: a finger taps the field and the heritage word "bisht" is typed letter by letter; the word and where it is heard appear as the letters come.',
    setup: async (ctx) => {
      await ctx.goto("/search", { waitUntil: "load" });
      await ctx.sleep(1500);
    },
    action: async (ctx) => {
      await ctx.sleep(800);
      await ctx.tap(ctx.page.locator('input[type="search"]').first(), "the search field");
      await ctx.sleep(500);
      await ctx.type("bisht", "the heritage word bisht", 240);
      await ctx.sleep(2600);
    },
    extra: { typing: "Text is typed one key at a time into the focused field. This browser has no on-screen keyboard, so none is shown." },
  },
  "home-tabs": {
    id: "g-home-tabs-en",
    shows: "Home: a finger taps the Places tab, then the Words tab, then the Stories tab again. The large number and the list change with each tab.",
    setup: home,
    action: async (ctx) => {
      await ctx.sleep(1000);
      await ctx.tap(ctx.page.locator("#home-places"), "the Places tab");
      await ctx.sleep(3000);
      await ctx.tap(ctx.page.locator("#home-words"), "the Words tab");
      await ctx.sleep(2600);
      await ctx.tap(ctx.page.locator("#home-stories"), "the Stories tab");
      await ctx.sleep(1800);
    },
  },
  "home-places-scroll": {
    id: "g-home-places-scroll-en",
    shows: "Home: a finger taps the Places tab and scrolls the list of places up.",
    setup: home,
    action: async (ctx) => {
      await ctx.sleep(900);
      await ctx.tap(ctx.page.locator("#home-places"), "the Places tab");
      await ctx.sleep(2200);
      await finger(ctx).scrollUp(300, "a finger scrolls the places up");
      await ctx.sleep(1600);
    },
  },
  "language-switch": {
    id: "g-language-switch-home-more-home",
    shows: "The app's language switch, from Home and back to it, in one take: Home in English, a finger taps More in the floating pill, on More it taps the Arabic side of the app language switch and the page turns to Arabic, then it taps Home in the pill and Home opens in Arabic at its top.",
    setup: home,
    action: async (ctx) => {
      const page = ctx.page;
      await ctx.sleep(1100);
      const more = await onScreenLink(page, "/more");
      await ctx.tap(more.link, more.inPill ? "More, in the floating pill" : "More");
      await page.waitForURL(/\/more$/, { timeout: 20_000 });
      await ctx.sleep(1300);
      await ctx.tap(page.locator('button[role="radio"][lang="ar"]').first(), "the Arabic side of the app language switch");
      await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
      ctx.mark("page_is_arabic");
      await ctx.sleep(1800);
      const back = await onScreenLink(page, "/home");
      await ctx.tap(back.link, back.inPill ? "Home, in the floating pill" : "the Home row on More");
      await page.waitForURL(/\/home$/, { timeout: 20_000 });
      await ctx.sleep(3000);
    },
  },
  more: {
    id: "g-more-en",
    shows: "More: the app's settings and the rest of its screens, a finger scrolls down the page.",
    setup: async (ctx) => {
      await ctx.goto("/more", { waitUntil: "load" });
      await ctx.sleep(1500);
    },
    action: async (ctx) => {
      await ctx.sleep(1000);
      await finger(ctx).scrollUp(330, "a finger scrolls More up");
      await ctx.sleep(900);
      await finger(ctx).scrollUp(330, "a finger scrolls More up again");
      await ctx.sleep(1400);
    },
  },
  "home-top": {
    id: "g-home-top-en",
    shows: "Home as it opens, in English, held for three seconds with nothing tapped (the same place as g-home-top-ar).",
    setup: home,
    action: async (ctx) => {
      await ctx.sleep(3200);
    },
  },
  "home-top-ar": {
    id: "g-home-top-ar",
    lang: "ar",
    shows: "Home as it opens, in Arabic, held for three seconds with nothing tapped (the same place as g-home-top-en). Arabic was chosen with the app's own switch on More before the take.",
    setup: home,
    action: async (ctx) => {
      await ctx.sleep(3200);
    },
  },
};

(async () => {
  for (const [name, take] of Object.entries(TAKES)) {
    if (only.size && !only.has(name)) continue;
    const started = Date.now();
    try {
      const result = await runTake({
        id: `${take.id}-${scale}x`,
        outDir: OUT,
        scale,
        speech: take.speech || "blocked",
        lang: take.lang || "en",
        shows: take.shows,
        setup: take.setup,
        action: take.action,
        pre: scale === 3 ? 1300 : 600,
        post: 700,
        extra: {
          ...(take.extra || {}),
          ...(process.env.CAPTURE_NO_TRANSLATE === "1"
            ? { browser_profile: "A fresh browser profile whose preferences turn off the browser's own offer to translate the page; that offer is a bubble of the browser that would sit over the top of an Arabic page. Nothing in the page changes." }
            : {}),
        },
      });
      const repeats = result.repeated_frames_in_motion;
      console.log(`${name}: ${result.file} ${result.frames} frames ${result.seconds} s, new pictures a second ${result.measured_new_frames_per_second}, mse ${result.display_matches_page_mse}, repeats ${repeats ? repeats.whole_picture_repeats : "?"} of ${repeats ? repeats.frames_with_motion : "?"}, link_bar ${result.browser_link_bar ? result.browser_link_bar.seen : "?"}, blocked ${result.blocked.length}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
    } catch (error) {
      console.log(`${name}: FAILED ${String(error.message || error).slice(0, 400)}`);
    }
  }
})();
