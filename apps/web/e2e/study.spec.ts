import { expect, test, type Page } from "@playwright/test";
import { LANG_STORAGE_KEY } from "../i18n/LanguageProvider";
import { SCREENS } from "../lib/app/screens";
import saved from "../lib/stories/saved.json";

// The results page and the listener study in a phone browser. The study did
// not run: Results shows no study, and no screen of the app links to /study,
// which still opens by its address. The study's English lines are in
// lib/study/captions.json (one fixed batch, run once on 14 December 2026), so
// /study names where its clips come from and starts. None of these pages
// sends anything on the steps checked here: no POST, no translation, no
// speech service, no audio.

/** Every request that leaves the app or is not a plain GET. */
function watchRequests(page: Page, appUrl: string): string[] {
  const app = new URL(appUrl).origin;
  const outside: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || new URL(request.url()).origin !== app) {
      outside.push(`${request.method()} ${request.url()}`);
    }
  });
  return outside;
}

/** The big number under "Rawi, word error rate" at the top of /results. */
function headline(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("xpath=following-sibling::p[1]");
}

test("the results page shows Rawi's numbers and the weak spot, and no listener study", async ({ page, baseURL }) => {
  const outside = watchRequests(page, baseURL ?? "");
  await page.goto("/results");
  await expect(page.getByRole("heading", { level: 1, name: "Results" })).toBeVisible();
  await expect(headline(page, "Rawi, word error rate")).toHaveText("11.9%");
  await expect(page.getByText("Version 0: 16.0%", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: /Casablanca/ }).click();
  await expect(headline(page, "Rawi, word error rate")).toHaveText("22.6%");
  await page.getByRole("tab", { name: /Heritage/ }).click();
  await expect(headline(page, "Rawi, word error rate")).toHaveText("4.4%");
  await expect(page.getByText("Synthetic speech, not checked by a native speaker")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Where Rawi is weaker" })).toBeAttached();
  await expect(page.getByText(/9\.2 against 8\.4/).first()).toBeAttached();
  await expect(page.getByRole("heading", { name: "Listener study" })).toHaveCount(0);
  await expect(page.locator('a[href^="/study"], a[href="#results-study"], #results-study')).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("no screen of the app links to the study, in English and Arabic", async ({ page }) => {
  const paths = [
    ...Object.values(SCREENS)
      .filter((screen) => screen.ready)
      .map((screen) => screen.href),
    `/story/${saved.stories[0].id}`,
    "/word/bisht",
  ];
  for (const lang of ["en", "ar"]) {
    await page.goto("/");
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LANG_STORAGE_KEY, lang]);
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("h1").first(), `${lang} ${path}`).toBeAttached();
      await expect(page.locator('a[href^="/study"]'), `${lang} ${path}`).toHaveCount(0);
    }
  }
});

test("the study names where its clips come from and starts, in English and Arabic", async ({ page, baseURL }) => {
  const outside = watchRequests(page, baseURL ?? "");
  await page.goto("/study");
  await expect(page.getByRole("heading", { name: "Where the clips come from" })).toBeAttached();
  await expect(page.getByText(/real Emirati speech from Mixat/)).toContainText("Maryam Khalifa Al Ali and Hanan Aldarmaki");
  await expect(page.getByText(/real Emirati speech from Mixat/)).toContainText("CC BY-NC-SA 4.0");
  await expect(page.getByRole("link", { name: /Mixat on Hugging Face/ })).toHaveAttribute(
    "href",
    "https://huggingface.co/datasets/sqrk/mixat-tri",
  );
  await expect(page.getByRole("link", { name: /Licence text/ })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-nc-sa/4.0/",
  );
  await expect(page.getByText("The study is not ready yet.", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your number" })).toBeVisible();

  await page.evaluate(() => window.localStorage.setItem("rawi.lang", "ar"));
  await page.goto("/study");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "مصدر المقاطع" })).toBeAttached();
  await expect(page.getByRole("link", { name: /Mixat على Hugging Face/ })).toHaveAttribute(
    "href",
    "https://huggingface.co/datasets/sqrk/mixat-tri",
  );
  await page.getByRole("button", { name: "ابدأ", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "رقمك" })).toBeVisible();
  expect(outside).toEqual([]);
});
