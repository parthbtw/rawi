// Lists what each screen offers (controls, names, places) so the capture
// scripts tap real controls. Speech and OpenAI are blocked. Reads only.
//   node probe.cjs <out dir> [path ...]
const { BASE, launch, newPhone, settle, writeJson } = require("./lib/phone.cjs");
const [out, ...paths] = process.argv.slice(2);
(async () => {
  const browser = await launch();
  const blocked = [];
  const { page } = await newPhone(browser, { scale: 1, log: (e) => blocked.push(e) });
  const report = {};
  for (const p of paths) {
    await page.goto(BASE + p, { waitUntil: "networkidle" }).catch((e) => (report[p + " error"] = String(e).slice(0, 200)));
    await settle(page, 1200);
    report[p] = await page.evaluate(() => {
      const seen = [];
      const q = 'a[href], button, [role="tab"], [role="radio"], [role="switch"], input, textarea, select, [role="button"], summary, audio, [data-testid], h1, h2';
      for (const el of document.querySelectorAll(q)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const name = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || el.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 70);
        seen.push(
          [
            el.tagName.toLowerCase() + (el.getAttribute("role") ? `[${el.getAttribute("role")}]` : "") + (el.getAttribute("type") ? `(${el.getAttribute("type")})` : ""),
            name,
            el.getAttribute("href") || "",
            el.dataset.testid || "",
            el.id || "",
            `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
            [...el.attributes].filter((a) => /^(aria-selected|aria-checked|aria-pressed|aria-expanded|data-state|data-activity|lang)$/.test(a.name)).map((a) => `${a.name}=${a.value}`).join(" "),
          ].join(" | "),
        );
      }
      return { title: document.title, lang: document.documentElement.lang, dir: document.documentElement.dir, height: document.documentElement.scrollHeight, items: seen };
    });
    await page.screenshot({ path: `${out}/${p.replace(/\W+/g, "_") || "root"}.png`, fullPage: false }).catch(() => {});
  }
  report.blocked = blocked;
  writeJson(`${out}/probe.json`, report);
  for (const [p, r] of Object.entries(report)) {
    if (!r.items) { console.log(p, JSON.stringify(r).slice(0, 600)); continue; }
    console.log(`\n== ${p} | ${r.title} | ${r.lang} ${r.dir} | h=${r.height}`);
    for (const line of r.items) console.log("  " + line);
  }
  await browser.close();
})();
