// Which fonts drew the text of each screen, read from the browser itself
// (CDP CSS.getPlatformFontsForNode). It reads only; nothing on a page changes.
//
//   node fonts-audit.cjs <out.json> [en|ar|both]
//
// A "web" font is one the app serves (Albert Sans, Readex Pro). Anything else
// came from the capture machine, so it is listed with the text it drew.
const { launch, newPhone, settle, switchLanguage, writeJson, BASE } = require("./lib/phone.cjs");

const PAGES = [
  "/",
  "/home",
  "/clip",
  "/search",
  "/more",
  "/results",
  "/majlis",
  "/majlis/join",
  "/majlis/new",
  "/passport",
  "/word/bisht",
  "/story/heritage-2",
  "/card/example-heritage-2",
  "/card/example-stall-dates",
  "/card/new",
  "/listen",
];

async function fontsOnPage(cdp) {
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  const found = new Map();
  const walk = async (node) => {
    const texts = (node.children || []).filter((child) => child.nodeType === 3 && child.nodeValue.trim());
    if (node.nodeType === 1 && texts.length > 0 && !/^(SCRIPT|STYLE|NOSCRIPT|TITLE)$/.test(node.nodeName)) {
      try {
        const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: node.nodeId });
        const sample = texts.map((child) => child.nodeValue.trim()).join(" ").slice(0, 48);
        for (const font of fonts) {
          const key = `${font.familyName}|${font.isCustomFont ? "web" : "machine"}`;
          const entry = found.get(key) || { family: font.familyName, from: font.isCustomFont ? "web" : "machine", glyphs: 0, samples: [] };
          entry.glyphs += font.glyphCount;
          if (entry.samples.length < 8 && !entry.samples.includes(sample)) entry.samples.push(sample);
          found.set(key, entry);
        }
      } catch {
        // a node that left the page while we walked
      }
    }
    for (const child of node.children || []) await walk(child);
    if (node.contentDocument) await walk(node.contentDocument);
    for (const shadow of node.shadowRoots || []) await walk(shadow);
  };
  await walk(root);
  await cdp.send("CSS.disable");
  await cdp.send("DOM.disable");
  return [...found.values()].sort((a, b) => b.glyphs - a.glyphs);
}

(async () => {
  const out = process.argv[2];
  const which = process.argv[3] || "both";
  if (!out) throw new Error("usage: node fonts-audit.cjs <out.json> [en|ar|both]");
  const browser = await launch();
  const report = { base: BASE, checked_utc: new Date().toISOString(), pages: [], machine_fonts: {} };
  for (const lang of which === "both" ? ["en", "ar"] : [which]) {
    const { context, page, cdp } = await newPhone(browser, { speech: "blocked" });
    if (lang === "ar") {
      await page.goto(BASE + "/more", { waitUntil: "networkidle" });
      await settle(page, 400);
      await page.locator('button[role="radio"][lang="ar"]').first().click();
      await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
    }
    for (const route of PAGES) {
      await page.goto(BASE + route, { waitUntil: "networkidle" }).catch(() => {});
      await settle(page, 700);
      const fonts = await fontsOnPage(cdp);
      report.pages.push({ page: route, language: lang, fonts });
      for (const font of fonts) {
        if (font.from !== "machine") continue;
        const entry = (report.machine_fonts[font.family] ||= { glyphs: 0, where: [] });
        entry.glyphs += font.glyphs;
        entry.where.push({ page: route, language: lang, glyphs: font.glyphs, samples: font.samples });
      }
      console.log(lang, route, fonts.map((font) => `${font.family}${font.from === "web" ? "*" : ""}:${font.glyphs}`).join("  "));
    }
    await context.close();
  }
  await browser.close();
  writeJson(out, report);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
