import { expect, type Locator, type Page, test } from "@playwright/test";
import { LANG_STORAGE_KEY } from "../i18n/LanguageProvider";
import { ar } from "../i18n/strings.ar";
import { en } from "../i18n/strings.en";

// The Voice card maker on a short phone screen: 390 by 664 is an iPhone in
// Safari with its toolbar showing. Nothing may lie over the big Start
// recording button, so a tap anywhere on it starts recording, in English and
// in Arabic, both as the maker opens and once the button is scrolled into
// view.

// Taps at the left end, the middle and the right end of the button, near its
// top, on its middle line and near its bottom, where they are on screen.
async function expectNothingOver(page: Page, start: Locator, when: string) {
  const box = await start.boundingBox();
  expect(box, when).not.toBeNull();
  if (!box) return 0;
  const height = page.viewportSize()?.height ?? 0;
  let taps = 0;
  for (const y of [box.y + 6, box.y + box.height / 2, box.y + box.height - 6]) {
    if (y < 0 || y > height) continue;
    for (const x of [box.x + 12, box.x + box.width / 2, box.x + box.width - 12]) {
      const reaches = await start.evaluate(
        (button, [px, py]) => button.contains(document.elementFromPoint(px, py)),
        [x, y] as const,
      );
      expect(reaches, `${when}: a tap at ${Math.round(x)}, ${Math.round(y)} reaches Start recording`).toBe(true);
      taps += 1;
    }
  }
  return taps;
}

for (const [lang, t] of [
  ["en", en],
  ["ar", ar],
] as const) {
  test(`nothing covers the maker's Start recording button at 390 by 664 (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.addInitScript(
      ([key, value]) => {
        window.localStorage.setItem(key, value);
      },
      [LANG_STORAGE_KEY, lang] as const,
    );
    await page.goto("/card/new");
    await expect(page.getByRole("heading", { level: 1, name: t.voiceCard.makeTitle })).toBeVisible();

    // The sheet's own big button (the sheet is the page's main landmark).
    const start = page.getByRole("main").getByRole("button", { name: t.voiceCard.start });
    await expect(start).toBeVisible();
    await expectNothingOver(page, start, "as the maker opens");

    await start.scrollIntoViewIfNeeded();
    expect(await expectNothingOver(page, start, "scrolled into view")).toBe(9);
  });
}
