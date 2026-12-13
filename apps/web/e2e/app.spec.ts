import { expect, test } from "@playwright/test";
import glossary from "@rawi/glossary";
import saved from "../lib/stories/saved.json";

// The app around Clip: Welcome, Home, words, Search and More, on a phone.

test("Welcome leads to Home and its menu changes the app language", async ({ page }) => {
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
  await expect(page).toHaveURL(/\/home$/);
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
  for (const href of hrefs) {
    expect(["/listen", "/majlis/join", "/majlis/new", "/card/new", "/passport", "/results"]).not.toContain(href);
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

test("More keeps the caption size and the reading language", async ({ page }) => {
  await page.goto("/more");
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

test("the offline page speaks both languages", async ({ request }) => {
  const response = await request.get("/offline.html");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("You are offline");
  expect(html).toContain("أنت غير متصل بالإنترنت");
});
