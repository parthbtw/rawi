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
import glossary from "@rawi/glossary";
import arabicExplanations from "@rawi/glossary/explanations-ar";
import { ar } from "../i18n/strings.ar";
import { en } from "../i18n/strings.en";
import { SCREENS } from "../lib/app/screens";
import saved from "../lib/stories/saved.json";
import { build } from "../tests/live/audio";
import { encodeWav } from "./wav";

// The app around Clip: Welcome, Home, words, Search and More, on a phone.

// Home from Welcome by taps, through the menu: Start listening opens Listen
// once that screen is in, and the menu keeps leading Home.
async function homeFromWelcome(page: Page) {
  await page.getByRole("button", { name: "Open the menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test("Welcome's menu changes the app language, and Start listening opens Listen once it is in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Al Dhafra’s voices, understood\./i);

  await page.getByRole("button", { name: "Open the menu" }).click();
  const menu = page.getByRole("dialog");
  await expect(menu.getByRole("link", { name: "Home" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Clip" })).toBeVisible();
  await menu.getByRole("radio", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await menu.getByRole("radio", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Start listening" }).click();
  await expect(page).toHaveURL(SCREENS.listen.ready ? /\/listen$/ : /\/home$/);
});

test("Home shows the real collections and opens a story and a word", async ({ page }) => {
  await page.goto("/home");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0)).toContainText(String(glossary.terms.length));
  await expect(tabs.nth(1)).toContainText(String(saved.stories.length));

  // Words: every glossary word, opened in a sheet.
  await tabs.nth(0).click();
  const mazayna = glossary.terms.find((term) => term.id === "mazayna");
  if (!mazayna) throw new Error("the glossary has no mazayna entry");
  await page.getByRole("button", { name: /^Mazayna/ }).first().click();
  await expect(page.getByRole("dialog").getByTestId("term-card")).toContainText(mazayna.explanation_en);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Places: each with its real number of words.
  await tabs.nth(2).click();
  const madinatZayed = glossary.terms.filter((term) => (term as { place?: string }).place === "madinat-zayed").length;
  await expect(page.getByRole("button", { name: new RegExp(`Madinat Zayed.*${madinatZayed} words`) })).toBeVisible();

  // Stories open their player.
  await tabs.nth(1).click();
  await page.getByRole("link", { name: /They got a full scholarship/ }).click();
  await expect(page).toHaveURL(/\/story\/mixat-test-00564$/);
  await expect(page.getByTestId("caption-line").first()).toBeVisible();
});

test("Home links only to finished screens", async ({ page }) => {
  await page.goto("/home");
  const hrefs = await page.locator("a[href]").evaluateAll((links) =>
    links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
  );
  // The unfinished screens follow the flags, so this holds before and after each one lands.
  // Once every screen is in, the list is empty and nothing is left to hide.
  const unfinished = Object.values(SCREENS)
    .filter((screen) => !screen.ready)
    .map((screen) => screen.href);
  for (const href of hrefs) {
    expect(unfinished).not.toContain(href);
  }
});

test("The icons beside Home's search field open their screens once those are in", async ({ page }) => {
  await page.goto("/home");
  const icons = [
    { screen: SCREENS.majlisJoin, icon: page.getByRole("link", { name: "Join a Majlis" }) },
    { screen: SCREENS.passport, icon: page.getByTestId("passport-count") },
  ];
  for (const { screen, icon } of icons) {
    if (!screen.ready) {
      await expect(icon.and(page.locator("a"))).toHaveCount(0);
      continue;
    }
    // The design fades these icons while the search field has focus. A tap
    // must still reach the icon and not fall through to the field.
    await page.goto("/home");
    await icon.filter({ visible: true }).click();
    await expect(page).toHaveURL(new RegExp(`${screen.href}$`));
  }
});

// Welcome's menu had no visible label and Home's passport badge had none.
// Both now show their name, and Home's fourth action tile runs off the edge
// so the row reads as one that scrolls, as in the design.
test("Welcome's menu and Home's passport badge show their names, and Home's fourth tile peeks in, in English and in Arabic", async ({
  page,
}) => {
  const names = {
    en: { menu: "Menu", passport: "Passport", tiles: "Actions" },
    ar: { menu: "القائمة", passport: "الجواز", tiles: "الإجراءات" },
  };
  const size = page.viewportSize() ?? { width: 412, height: 839 };
  await page.goto("/more");
  for (const lang of ["en", "ar"] as const) {
    await page.evaluate((value) => window.localStorage.setItem("rawi.lang", value), lang);
    await page.setViewportSize(size);

    // Welcome: the menu says what it is, and its name holds that word for
    // voice control.
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const menu = page.locator("header button[aria-haspopup='dialog']");
    await expect(menu.getByText(names[lang].menu, { exact: true })).toBeVisible();
    await expect(menu).toHaveAccessibleName(new RegExp(names[lang].menu, "i"));

    // Home: the badge's word sits under its icon, which stays level with the
    // Majlis icon beside it; the word is nearer the passport icon than the
    // Majlis icon, never passes the badge's end, clears the tabs and the
    // screen's edges, and is part of the link's name.
    await page.goto("/home");
    const badge = page.getByTestId("passport-count");
    await expect(badge.getByText(names[lang].passport, { exact: true })).toBeVisible();
    await expect(badge).toHaveAccessibleName(new RegExp(names[lang].passport));
    const place = await badge.evaluate((link) => {
      const box = (el: Element | Range | null | undefined) => {
        const rect = el?.getBoundingClientRect();
        return rect ? { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right } : null;
      };
      return {
        badge: box(link),
        icon: box(link.querySelector("svg")),
        beside: box(link.previousElementSibling?.querySelector("svg")),
        // The text itself, not its box, which is wider to centre it.
        word: (() => {
          const name = link.querySelector("span[class*='_name']");
          if (!name) return null;
          const range = document.createRange();
          range.selectNodeContents(name);
          return box(range);
        })(),
        tabs: box(document.querySelector("[role='tablist']")),
        // The search field's pill ends where the search row keeps room for
        // the icons beside it.
        pill: (() => {
          const field = document.querySelector("input[type='search']")?.parentElement;
          if (!field) return null;
          const rect = field.getBoundingClientRect();
          const room = Number.parseFloat(getComputedStyle(field).getPropertyValue("--search-rest-gap"));
          return { start: rect.left + room, end: rect.right - room };
        })(),
        width: window.innerWidth,
      };
    });
    if (!place.badge || !place.icon || !place.beside || !place.word || !place.tabs || !place.pill) {
      throw new Error(`${lang}: the badge's parts are missing`);
    }
    expect(Math.abs(place.icon.top + place.icon.bottom - place.beside.top - place.beside.bottom) / 2).toBeLessThan(1);
    expect(place.word.top).toBeGreaterThanOrEqual(place.icon.bottom);
    expect(place.word.bottom).toBeLessThanOrEqual(place.tabs.top - 8);
    const middle = (edges: { left: number; right: number }) => (edges.left + edges.right) / 2;
    expect(Math.abs(middle(place.word) - middle(place.icon))).toBeLessThan(
      Math.abs(middle(place.word) - middle(place.beside)),
    );
    if (lang === "en") expect(place.word.right).toBeLessThanOrEqual(place.badge.right);
    else expect(place.word.left).toBeGreaterThanOrEqual(place.badge.left);
    // The badge keeps its size, so the Majlis icon stays off the field.
    if (lang === "en") expect(place.beside.left).toBeGreaterThanOrEqual(place.pill.end);
    else expect(place.beside.right).toBeLessThanOrEqual(place.pill.start);
    expect(place.word.left).toBeGreaterThanOrEqual(8);
    expect(place.word.right).toBeLessThanOrEqual(place.width - 8);

    // On phones 375 to 430 points wide, a quarter to three quarters of the
    // fourth tile shows at the row's end.
    const row = page.getByRole("navigation", { name: names[lang].tiles });
    for (const width of [375, 390, 430]) {
      await page.setViewportSize({ width, height: size.height });
      const shown = await row.evaluate((nav) =>
        [...nav.querySelectorAll("a, button")].map((tile) => {
          const rect = tile.getBoundingClientRect();
          return (Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0)) / rect.width;
        }),
      );
      for (const share of shown.slice(0, 3)) expect(share, `${lang} ${width}`).toBeCloseTo(1, 2);
      expect(shown[3], `${lang} ${width}`).toBeGreaterThan(0.25);
      expect(shown[3], `${lang} ${width}`).toBeLessThan(0.75);
    }
  }
});

test("Home's Majlis tile opens the Majlis page, where joining comes first", async ({ page }) => {
  test.skip(!SCREENS.majlis.ready, "The Majlis page is not in yet.");
  await page.goto("/home");
  const row = page.getByRole("navigation", { name: "Actions" }).filter({ visible: true });
  const tile = row.getByRole("link", { name: "Majlis", exact: true });
  await expect(tile).toHaveAttribute("href", "/majlis");
  await tile.click();
  await expect(page).toHaveURL(/\/majlis$/);
  // A visitor told to join lands where Join a Majlis is offered, not on the
  // host's page.
  await expect(page.locator('main a[href="/majlis/join"]').filter({ visible: true })).toBeVisible();
});

test("Search finds words, stories and places", async ({ page }) => {
  await page.goto("/search");
  await page.getByRole("searchbox").fill("scholarship");
  await expect(page.getByRole("link", { name: /They got a full scholarship/ })).toBeVisible();
  await page.getByRole("searchbox").fill("مزاينة");
  await page.getByRole("button", { name: /^Mazayna/ }).first().click();
  await expect(page.getByRole("dialog").getByTestId("term-card")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("searchbox").fill("zzzz");
  await expect(page.getByText("Nothing matches “zzzz”.")).toBeVisible();
});

test("Home's search field shows results in place", async ({ page }) => {
  await page.goto("/home");
  await page.getByRole("searchbox").fill("liwa");
  await expect(page.getByTestId("search-results")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Liwa/ }).first()).toBeVisible();
});

/** Whether the element is fully shown and a tap on its middle reaches it. */
function tappable(locator: Locator) {
  return locator.evaluate((element) => {
    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity);
    }
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { opacity, reached: hit !== null && element.contains(hit), big: box.width >= 44 && box.height >= 44 };
  });
}

test("Cancel stays in view and takes a tap while the search field has focus", async ({ page }) => {
  // Home: Cancel clears the search and brings the collections back.
  await page.goto("/home");
  const homeField = page.getByRole("searchbox");
  await homeField.fill("liwa");
  await expect(homeField).toBeFocused();
  const homeCancel = page.getByRole("button", { name: "Cancel" });
  await expect.poll(() => tappable(homeCancel)).toEqual({ opacity: 1, reached: true, big: true });
  await homeCancel.click();
  await expect(homeField).toHaveValue("");
  await expect(page.getByTestId("search-results")).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(3);

  // Search opens with its field focused; Cancel leaves it.
  await page.goto("/search");
  const field = page.getByRole("searchbox");
  await expect(field).toBeFocused();
  const cancel = page.getByRole("button", { name: "Cancel" });
  await expect.poll(() => tappable(cancel)).toEqual({ opacity: 1, reached: true, big: true });
  await field.fill("liwa");
  await expect(field).toBeFocused();
  await expect.poll(() => tappable(cancel)).toEqual({ opacity: 1, reached: true, big: true });
  await cancel.click();
  await expect(page).toHaveURL(/\/home$/);
});

test("More keeps the caption size and the reading language", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/more");
  // The three text sizes fit one row at 390 points.
  const sizes = page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio");
  await expect(sizes).toHaveCount(3);
  const tops = await sizes.evaluateAll((radios) => radios.map((radio) => Math.round(radio.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await page.getByRole("radio", { name: "Larger" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");
  await page.getByRole("radio", { name: "Arabic only" }).click();

  await page.goto(`/story/${saved.stories[0].id}`);
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "larger");
  await expect(page.getByTestId("caption-line").first()).toBeVisible();
  await expect(page.getByTestId("caption-line").locator('p[lang="en"]')).toHaveCount(0);
});

test("a word has its own page", async ({ page }) => {
  const bisht = glossary.terms.find((term) => term.id === "bisht");
  if (!bisht) throw new Error("the glossary has no bisht entry");
  await page.goto("/word/bisht");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(bisht.term);
  await expect(page.getByText(bisht.explanation_en)).toBeVisible();
});

test("a link to a word or a story that is not here opens Rawi's own page, in English and in Arabic", async ({
  page,
}) => {
  await page.goto("/more");
  for (const [lang, word, story, home] of [
    ["en", "This word is not in the glossary.", "This story is not here.", "Home"],
    ["ar", "هذه الكلمة ليست في قائمة الكلمات.", "هذه القصة غير موجودة.", "الرئيسية"],
  ] as const) {
    await page.evaluate((value) => window.localStorage.setItem("rawi.lang", value), lang);
    for (const [path, text] of [
      ["/word/no-such-word", word],
      ["/story/no-such-story", story],
    ] as const) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByText(text), `${lang} ${path}`).toBeVisible();
      await expect(page.getByText("This page could not be found.")).toHaveCount(0);
      await expect(page.getByRole("link", { name: home, exact: true })).toHaveAttribute("href", "/home");
    }
  }
  await page.getByRole("link", { name: "الرئيسية", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test("long rows on a word's page keep space between them, and one line rows keep their height", async ({ page }) => {
  // Meaning and In Al Dhafra sat on top of each other with no space between
  // them (item 2k of the final list). The rows are the shared InfoRows. Rows
  // are measured at rest, without the motion that brings them in.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/more");
  for (const t of [en, ar]) {
    const lang = t === en ? "en" : "ar";
    await page.evaluate((value) => window.localStorage.setItem("rawi.lang", value), lang);
    await page.goto("/word/bisht");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const labels = [t.word.howToSay, t.word.meaning, t.word.alDhafra, t.word.source];
    await expect(page.locator("dl > div > dt").filter({ hasText: t.word.source })).toBeVisible();
    const [say, meaning, alDhafra, source] = await page.locator("dl > div").evaluateAll((rows, names) => {
      return names.map((name) => {
        const row = rows.find((candidate) => candidate.querySelector("dt")?.textContent === name);
        const value = row?.querySelector("dd");
        if (!row || !value) throw new Error(`no row named ${name}`);
        const range = document.createRange();
        range.selectNodeContents(value);
        const lines = [...range.getClientRects()].filter((rect) => rect.height > 0);
        return {
          height: row.getBoundingClientRect().height,
          top: Math.min(...lines.map((rect) => rect.top)),
          bottom: Math.max(...lines.map((rect) => rect.bottom)),
        };
      });
    }, labels);
    expect(alDhafra.top - meaning.bottom, `${lang}: space between Meaning and In Al Dhafra`).toBeGreaterThanOrEqual(10);
    expect(say.height, `${lang}: a row with a copy button`).toBe(44);
    expect(source.height, `${lang}: a one line row`).toBe(39);
  }
});

/** -1 when the button's icon is drawn mirrored, 1 when not, counting every flip. */
function mirroring(button: Locator) {
  return button.evaluate((element) => {
    let sign = 1;
    for (let node = element.querySelector("svg") as Element | null; node; node = node.parentElement) {
      const scaleX = /^matrix\(([^,]+)/.exec(getComputedStyle(node).transform);
      if (scaleX && Number(scaleX[1]) < 0) sign = -sign;
      if (node === element) break;
    }
    return sign;
  });
}

test("every screen names itself with one main heading, in English and in Arabic", async ({ page }) => {
  // A screen reader user who moves by headings hears the screen's name first.
  await page.goto("/more");
  for (const lang of ["en", "ar"]) {
    await page.evaluate((value) => window.localStorage.setItem("rawi.lang", value), lang);
    const paths = ["/", "/home", "/clip", "/search", "/more", "/story/heritage-2", "/word/bisht", "/word/no-such-word"];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const main = page.getByRole("heading", { level: 1 });
      await expect(main, `${lang} ${path}`).toHaveCount(1);
      await expect(main, `${lang} ${path}`).not.toHaveText("");
    }
  }
});

test("back arrows point back in English and in Arabic", async ({ page }) => {
  await page.goto("/more");
  for (const [lang, expected] of [
    ["en", 1],
    ["ar", -1],
  ] as const) {
    await page.evaluate((value) => window.localStorage.setItem("rawi.lang", value), lang);
    for (const path of ["/clip", "/story/heritage-2", "/word/bisht", "/more"]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const back = page.getByRole("button", { name: /^(Back|رجوع)$/ }).filter({ visible: true }).first();
      await expect.poll(() => mirroring(back), { message: `${lang} ${path}` }).toBe(expected);
    }
  }
});

test("a story reached by taps opens and plays again offline", async ({ page, context }) => {
  // Screens reached through links never reach the service worker as page
  // loads, so each screen asks it to keep the page and its build files.
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await homeFromWelcome(page);
  await page.getByRole("link", { name: /A wedding, lunch and the fish market/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/story\/heritage-2$/);
  await expect(page.getByTestId("play-button").filter({ visible: true })).toBeEnabled();
  const kept = () =>
    page.evaluate(async () => {
      const cache = await caches.open("rawi-v2-pages");
      return (await cache.keys()).map((request) => new URL(request.url).pathname);
    });
  await expect.poll(kept, { timeout: 15_000 }).toEqual(expect.arrayContaining(["/", "/home", "/story/heritage-2"]));

  await context.setOffline(true);
  try {
    await page.goto("/");
    await homeFromWelcome(page);
    await expect(page.getByRole("tab").filter({ visible: true })).toHaveCount(3);
    await page.getByRole("link", { name: /A wedding, lunch and the fish market/ }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/story\/heritage-2$/);
    const play = page.getByTestId("play-button").filter({ visible: true });
    await expect(play).toBeEnabled();
    await play.click();
    await expect
      .poll(() => page.locator("audio").first().evaluate((audio) => (audio as HTMLAudioElement).currentTime))
      .toBeGreaterThan(0.3);
  } finally {
    await context.setOffline(false);
  }
});

test("the offline page speaks both languages", async ({ request }) => {
  const response = await request.get("/offline.html");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("You are offline");
  expect(html).toContain("أنت غير متصل بالإنترنت");
});

// The pill on Home records in place once Listen and the Voice card maker are
// both in: Chromium's fake microphone plays made-up speech, the stub speech
// service captions it, and Stop hands the recording to the maker.
test.describe("the pill on Home as a recorder", () => {
  // As HomePill's recorderReady(): Listen and the screen a recording goes to.
  test.skip(
    !(SCREENS.listen.ready && SCREENS.voiceCardNew.ready),
    "The mark records in place only once Listen and the Voice card maker are in.",
  );

  // The fake microphone is a launch option, which cannot change inside this
  // file, so these tests open a phone browser of their own.
  let browser: Browser | null = null;
  test.afterEach(async () => {
    await browser?.close();
    browser = null;
  });
  async function phoneWithMicrophone(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string | undefined) {
    const rate = 48_000;
    const audio = build(
      [
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 6 },
        { kind: "room", seconds: 2 },
      ],
      rate,
      5,
    );
    const samples = new Int16Array(audio.length);
    for (let i = 0; i < audio.length; i += 1) samples[i] = Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767);
    const microphone = join(tmpdir(), "rawi-home-pill-fake-microphone.wav");
    writeFileSync(microphone, encodeWav({ sampleRate: rate, channels: 1, samples }));
    browser = await playwright.chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-audio-capture=${microphone}`,
      ],
    });
    const context = await browser.newContext({ ...devices["Pixel 7"], baseURL, permissions: ["microphone"] });
    return context.newPage();
  }

  test("a tap on the mark records on Home, and Stop takes the recording to the Voice card maker", async ({
    playwright,
    baseURL,
  }) => {
    const page = await phoneWithMicrophone(playwright, baseURL);
    const outside: string[] = [];
    const asked: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      // The maker plays the recording back from a blob: address in the page.
      if (url.protocol === "blob:") return;
      if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") outside.push(request.url());
      if (url.port === "8000") asked.push(url.pathname);
    });

    await page.goto("/home");
    const pill = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await expect(pill.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/home");
    // Home never wakes the speech model as it opens: only the tap does.
    await page.waitForTimeout(1000);
    expect(asked).toEqual([]);

    await pill.getByRole("button", { name: "Record" }).click();
    const stop = pill.getByRole("button", { name: "Stop recording" });
    await expect(stop).toBeVisible();
    await expect(pill.getByText(/^Recording, [3-9] seconds$/)).toBeAttached({ timeout: 15_000 });
    await stop.click();

    await expect(page).toHaveURL(/\/card\/new$/, { timeout: 20_000 });
    await expect(page.locator('[data-step="check"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("السلام عليكم ورحمة الله وبركاته").filter({ visible: true }).first()).toBeVisible();
    expect(asked.length).toBeGreaterThan(0);
    expect(outside).toEqual([]);
  });

  test("a recording stopped within its first second stays on Home", async ({ playwright, baseURL }) => {
    const page = await phoneWithMicrophone(playwright, baseURL);
    await page.goto("/home");
    const pill = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await pill.getByRole("button", { name: "Record" }).click();
    const stop = pill.getByRole("button", { name: "Stop recording" });
    await expect(stop).toBeEnabled();
    await stop.click();
    await expect(pill.getByRole("button", { name: "Record" })).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/home$/);
  });
});

// Scrolled to its end, a page keeps its last line clear of the floating pill
// or the Play and Pause button: as drawn here, with an 80 px bottom safe
// area, and as Safari on iPhone draws it when its toolbar grows back at the
// end of a page and lifts every fixed control with it. Chromium has no
// toolbar that shrinks, so that case sets what the page reads from
// 100lvh - 100svh on such a phone (85 px here) and takes the same 85 px off
// the bottom of the viewport once the page is at its end.
test.describe("room under the last line", () => {
  test.use({ reducedMotion: "reduce" });

  const heard = "2026-12-15T10:00:00.000Z";
  const passport = {
    version: 1,
    words: glossary.terms.slice(0, 21).map((term) => ({
      id: term.id,
      firstHeard: heard,
      lastHeard: heard,
      times: 1,
      sources: ["story"],
    })),
  };
  const screens = [
    { path: "/home", tab: "#home-words" },
    { path: "/home", tab: "#home-stories" },
    { path: "/passport" },
    { path: "/more" },
    { path: "/story/heritage-2" },
  ];
  const cases = [
    { name: "as drawn", style: "", grow: 0 },
    { name: "with an 80 px safe area at the bottom", style: ":root { --safe-bottom: 80px !important; }", grow: 0 },
    {
      name: "when Safari's toolbar grows back by 85 px",
      style: "[class*='_pillSpace'], [class*='_controlSpace'] { --toolbar-room: 85px !important; }",
      grow: 85,
    },
  ];

  // The space between the lowest line of text in the page and the top of
  // the floating control, with the page at its end.
  function clearance(page: Page) {
    return page.evaluate(() => {
      const fixed = (el: Element) => {
        for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
          if (getComputedStyle(node).position === "fixed") return true;
        }
        return false;
      };
      const control = document.querySelector("nav[class*='_pill'], [data-testid='play-button']");
      if (!control) return null;
      let lowest = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent?.trim() || !el || fixed(el)) continue;
        if (el.closest(".sr-only, [aria-hidden='true'], [hidden]")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width >= 1 && rect.height >= 1) lowest = Math.max(lowest, rect.bottom);
        }
      }
      return control.getBoundingClientRect().top - lowest;
    });
  }

  for (const { name, style, grow } of cases) {
    test(`keeps the last line clear of the pill and Pause ${name}, in English and in Arabic`, async ({ page }) => {
      const size = page.viewportSize() ?? { width: 412, height: 839 };
      await page.goto("/more");
      for (const lang of ["en", "ar"]) {
        await page.evaluate(
          ([value, words, seen]) => {
            window.localStorage.setItem("rawi.lang", value);
            window.localStorage.setItem("rawi.passport.v1", words);
            window.localStorage.setItem("rawi.passport.seen.v1", seen);
          },
          [lang, JSON.stringify(passport), JSON.stringify(passport.words.map((word) => word.id))] as const,
        );
        for (const screen of screens) {
          const where = `${lang} ${screen.path} ${screen.tab ?? ""}`;
          await page.setViewportSize(size);
          await page.goto(screen.path);
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          await expect(page.locator("nav[class*='_pill'], [data-testid='play-button']")).toBeVisible();
          if (screen.tab) await page.locator(screen.tab).click();
          if (style) await page.addStyleTag({ content: style });
          await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
          if (grow) await page.setViewportSize({ width: size.width, height: size.height - grow });
          await expect.poll(() => clearance(page), { message: where }).toBeGreaterThanOrEqual(40);
        }
      }
    });
  }
});

// Parth's phrase of the day: one heritage word a day on Home, after the
// stories, picked by the date in the UAE. The page's clock is fixed, so the
// word is known: the judging days 21, 22 and 23 December (bisht, saloona,
// kanaad) each have a line from the example story, and 18 December (mazayna)
// has no story line.
test.describe("the phrase of the day on Home", () => {
  // Rows rise into place when a list first shows; measured without that travel.
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

  const block = (page: Page) => page.locator("[data-testid='daily-word'][data-term]");

  // Room between the first story's whole row and the floating bar over it.
  const storyRoom = (page: Page) =>
    page.evaluate(() => {
      const bar = document.querySelector("nav[class*='_pill']");
      const firstStory = document.querySelector("[role='tabpanel'] li");
      if (!bar || !firstStory) return Number.NaN;
      return bar.getBoundingClientRect().top - firstStory.getBoundingClientRect().bottom;
    });

  // Room between the phrase block's last line, its buttons, and the bar.
  const blockRoom = (page: Page) =>
    page.evaluate(() => {
      const bar = document.querySelector("nav[class*='_pill']");
      const actions = document.querySelector("[data-testid='daily-word'][data-term] button")?.parentElement;
      if (!bar || !actions) return Number.NaN;
      return bar.getBoundingClientRect().top - actions.getBoundingClientRect().bottom;
    });

  for (const lang of ["en", "ar"] as const) {
    test(`shows the word, adds it to the passport once and leaves the stories on the first screen, in ${
      lang === "en" ? "English" : "Arabic"
    }`, async ({ page }) => {
      const t = lang === "en" ? en : ar;
      const asked: string[] = [];
      page.on("request", (request) => {
        const url = request.url();
        if (url.startsWith("http://127.0.0.1:8000") || url.includes("/api/translate")) asked.push(url);
      });
      await page.clock.setFixedTime(new Date("2026-12-21T10:00:00+04:00"));
      await page.addInitScript((value) => window.localStorage.setItem("rawi.lang", value), lang);
      await page.goto("/home");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const daily = block(page);
      await expect(daily).toHaveAttribute("data-term", "bisht");
      // What a reader must know rides on the title line, on one line: in
      // Arabic that the meaning is a machine translation, and in both that
      // the sound is an example story's computer voice.
      const title = daily.getByText(
        [t.daily.title, ...(lang === "ar" ? [t.daily.machine] : []), t.common.exampleComputerVoice].join(" · "),
        { exact: true },
      );
      await expect(title).toBeVisible();
      expect(
        await title.evaluate((el) => el.getBoundingClientRect().height <= Number.parseFloat(getComputedStyle(el).lineHeight) + 1),
      ).toBe(true);

      // The word in Arabic, its Latin spelling and a one line meaning, in the
      // app's language, linked to the word's page.
      const bisht = glossary.terms.find((term) => term.id === "bisht");
      const arabic = arabicExplanations.entries.find((entry) => entry.id === "bisht");
      if (!bisht || !arabic) throw new Error("the glossary has no bisht entry");
      const row = daily.getByRole("link");
      await expect(row).toHaveAttribute("href", "/word/bisht");
      await expect(row.getByText(bisht.term, { exact: true })).toBeVisible();
      await expect(row.getByText(lang === "en" ? "Bisht" : bisht.transliteration, { exact: true })).toBeVisible();
      const meaning = row.getByText(lang === "en" ? bisht.explanation_en : arabic.explanation.ar, { exact: true });
      await expect(meaning).toBeVisible();
      const oneLine = await meaning.evaluate((el) => {
        const style = getComputedStyle(el);
        return el.getBoundingClientRect().height <= Number.parseFloat(style.lineHeight) + 1;
      });
      expect(oneLine).toBe(true);
      await expect(daily.getByRole("button", { name: t.daily.play })).toBeVisible();

      // The block comes after the stories, so the Stories heading and the
      // first story's whole row stay on the first screen, above the
      // floating pill.
      const lastStory = await page
        .getByRole("tabpanel")
        .getByRole("listitem")
        .last()
        .evaluate((el) => el.getBoundingClientRect().bottom);
      expect(await daily.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(lastStory);
      const pillTop = await page.locator("nav[class*='_pill']").evaluate((el) => el.getBoundingClientRect().top);
      const heading = await page.locator("#home-sheet-title").evaluate((el) => el.getBoundingClientRect().bottom);
      expect(heading).toBeLessThanOrEqual(pillTop);
      expect(await storyRoom(page)).toBeGreaterThanOrEqual(8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

      // Add to my passport: in the passport once, under its own source, and
      // the block says so, now and on the next visit.
      await daily.getByRole("button", { name: t.daily.add }).click();
      await expect(daily.getByRole("button", { name: t.daily.added })).toBeDisabled();
      const stored = () =>
        page.evaluate(() => JSON.parse(window.localStorage.getItem("rawi.passport.v1") ?? "null")?.words ?? []);
      expect(await stored()).toEqual([
        expect.objectContaining({ id: "bisht", times: 1, sources: ["daily"] }),
      ]);
      await page.reload();
      await expect(daily.getByRole("button", { name: t.daily.already })).toBeDisabled();
      await expect(daily.getByRole("button", { name: t.daily.add })).toHaveCount(0);
      expect(await stored()).toHaveLength(1);

      // Nothing here wakes the speech model or asks for a translation.
      expect(asked).toEqual([]);
    });
  }

  // 18 December has no story line and the judging days each have one. On
  // each, in both languages, the first story's whole row is clear of the
  // floating bar on a 390 by 844 phone, on a 375 by 812 one, and at the size
  // Safari leaves on a 390 by 844 iPhone with its toolbars showing (390 by
  // 664). Scrolled to the end, the phrase block's last line is clear of it.
  for (const lang of ["en", "ar"] as const) {
    test(`keeps the first story and the phrase block clear of the floating bar, iPhone Safari included, in ${
      lang === "en" ? "English" : "Arabic"
    }`, async ({ page }) => {
      const t = lang === "en" ? en : ar;
      await page.addInitScript((value) => window.localStorage.setItem("rawi.lang", value), lang);
      const days = [
        ["18", "mazayna"],
        ["21", "bisht"],
        ["22", "saloona"],
        ["23", "kanaad"],
      ] as const;
      for (const [day, word] of days) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.clock.setFixedTime(new Date(`2026-12-${day}T10:00:00+04:00`));
        await page.goto("/home");
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(block(page)).toHaveAttribute("data-term", word);
        await expect(block(page).getByRole("button", { name: t.daily.play })).toHaveCount(day === "18" ? 0 : 1);
        for (const size of [
          { width: 390, height: 844 },
          { width: 375, height: 812 },
          { width: 390, height: 664 },
        ]) {
          await page.setViewportSize(size);
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
          const where = `${lang} ${size.width}x${size.height} on 2026-12-${day}`;
          await expect.poll(() => storyRoom(page), { message: where }).toBeGreaterThanOrEqual(8);
          expect(await page.evaluate(() => document.documentElement.scrollWidth), where).toBeLessThanOrEqual(size.width);
          await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
          await expect.poll(() => blockRoom(page), { message: `${where}, at the end` }).toBeGreaterThanOrEqual(40);
        }
      }
    });
  }

  test("plays only the story line on a day whose word a saved story says, and offers no sound on other days", async ({
    page,
  }) => {
    // The sample store online answers byte ranges, so a line can start where
    // it starts. The stand-in server does not, so this route answers for it.
    const rate = 16000;
    const samples = new Int16Array(Math.round(rate * 10.5));
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 2000);
    const wav = encodeWav({ sampleRate: rate, channels: 1, samples });
    await page.route("**/samples/heritage-2.wav", async (route) => {
      const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? "");
      const headers = { "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" };
      if (!range) return route.fulfill({ status: 200, body: wav, headers });
      const from = Number(range[1]);
      const to = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
      return route.fulfill({
        status: 206,
        body: wav.subarray(from, to + 1),
        headers: { ...headers, "Content-Range": `bytes ${from}-${to}/${wav.length}` },
      });
    });

    await page.clock.setFixedTime(new Date("2026-12-22T10:00:00+04:00"));
    await page.goto("/home");
    const daily = block(page);
    await expect(daily).toHaveAttribute("data-term", "saloona");
    const audio = daily.locator("audio");
    // Every moment of the story that can be heard, as it plays.
    await audio.evaluate((el: HTMLAudioElement) => {
      const heard: number[] = [];
      Object.assign(window, { heard });
      el.addEventListener("timeupdate", () => {
        if (!el.muted && !el.paused) heard.push(el.currentTime);
      });
    });
    await daily.getByRole("button", { name: en.daily.play }).click();
    await expect(daily.getByRole("button", { name: en.daily.stop })).toBeVisible();
    // It stops at the line's end, 5.95 seconds into the story.
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.paused), { timeout: 8000 }).toBe(true);
    const stoppedAt = await audio.evaluate((el: HTMLAudioElement) => el.currentTime);
    expect(stoppedAt).toBeGreaterThanOrEqual(5.9);
    expect(stoppedAt).toBeLessThan(6.3);
    // Only the line was heard: it started at 3.52 seconds, not before.
    const heard = await page.evaluate(() => (window as unknown as { heard: number[] }).heard);
    expect(heard.length).toBeGreaterThan(0);
    expect(Math.min(...heard)).toBeGreaterThanOrEqual(3.5);
    expect(Math.max(...heard)).toBeLessThan(6.3);
    await expect(daily.getByRole("button", { name: en.daily.play })).toBeVisible();

    // 18 December: no saved story says mazayna, so there is no sound at all.
    await page.clock.setFixedTime(new Date("2026-12-18T10:00:00+04:00"));
    await page.goto("/home");
    await expect(daily).toHaveAttribute("data-term", "mazayna");
    await expect(daily.getByRole("button", { name: en.daily.play })).toHaveCount(0);
    await expect(daily.locator("audio")).toHaveCount(0);
    await expect(daily.getByText(en.daily.title, { exact: true })).toBeVisible();
    await expect(daily.getByText(en.common.exampleComputerVoice, { exact: false })).toHaveCount(0);
  });
});
