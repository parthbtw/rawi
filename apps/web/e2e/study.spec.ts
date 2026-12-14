import { expect, test, type Page } from "@playwright/test";

// The results page and the listener study in a phone browser. Until Parth
// approves the one translation batch, /study must say it is not ready and
// must not start. None of these pages sends anything: no POST, no
// translation, no speech service, no audio.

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

test("the results page shows Rawi's numbers, the weak spot and the planned study", async ({ page, baseURL }) => {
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
  await expect(page.getByText("Planned for Thursday 17 December 2026")).toBeAttached();
  expect(outside).toEqual([]);
});

test("the study says it is not ready and cannot start, in English and Arabic", async ({ page, baseURL }) => {
  const outside = watchRequests(page, baseURL ?? "");
  await page.goto("/study");
  await expect(page.getByText("The study is not ready yet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();

  await page.evaluate(() => window.localStorage.setItem("rawi.lang", "ar"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByText("الدراسة ليست جاهزة بعد.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "ابدأ", exact: true })).toBeDisabled();
  expect(outside).toEqual([]);
});
