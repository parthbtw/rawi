import { expect, type Locator, type Page, test } from "@playwright/test";
import glossary from "@rawi/glossary";
import { SCREENS } from "../lib/app/screens";
import saved from "../lib/stories/saved.json";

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
  await page.goto("/word/no-such-word");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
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
    for (const path of ["/", "/home", "/clip", "/search", "/more", "/story/heritage-2", "/word/bisht"]) {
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
