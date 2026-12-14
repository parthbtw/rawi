// Writes the logo files and app icons drawn in design/icons.ts:
//   ../../docs/design/logo/*.svg      the mark, the small mark, the app icon,
//                                     the maskable icon and the ground pattern
//   app/icon.svg, app/favicon.ico     the favicon (small mark on the icon ground)
//   app/apple-icon.png                the Apple touch icon, 180 x 180
//   public/icons/*.png                the manifest icons (192, 512, maskable 512)
// Run with: pnpm --filter @rawi/web design:icons (Node 22.18 or newer). The
// PNG files are drawn by the Chromium that Playwright uses for the e2e tests.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { makeIcons } from "./icons.ts";
import * as mark from "./mark.ts";
import * as tokens from "./tokens.ts";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const logoDir = join(web, "..", "..", "docs", "design", "logo");
mkdirSync(logoDir, { recursive: true });
mkdirSync(join(web, "public", "icons"), { recursive: true });

const icons = makeIcons(mark, tokens);

const write = (path, text) => {
  writeFileSync(path, `${text}\n`);
  console.log(`wrote ${path}`);
};

for (const [name, svg] of Object.entries(icons.LOGO_FILES)) write(join(logoDir, name), svg);
write(join(web, "app", "icon.svg"), icons.FAVICON_SVG);

// PNG files, drawn by Chromium at their exact size.
const browser = await chromium.launch().catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function png(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  const sized = svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${sized}</body></html>`);
  return page.screenshot({ clip: { x: 0, y: 0, width: size, height: size }, omitBackground: true });
}

const files = [
  [join(web, "public", "icons", "icon-192.png"), icons.APP_ICON_SVG, 192],
  [join(web, "public", "icons", "icon-512.png"), icons.APP_ICON_SVG, 512],
  [join(web, "public", "icons", "icon-maskable-512.png"), icons.MASKABLE_ICON_SVG, 512],
  [join(web, "app", "apple-icon.png"), icons.APPLE_ICON_SVG, 180],
];
for (const [path, svg, size] of files) {
  writeFileSync(path, await png(svg, size));
  console.log(`wrote ${path}`);
}

// favicon.ico holds 16, 32 and 48 px pictures stored as PNG, which every
// current browser reads.
const icoSizes = [16, 32, 48];
const pictures = [];
for (const size of icoSizes) {
  pictures.push(await png(size < 32 ? icons.FAVICON_16_SVG : icons.FAVICON_SVG, size));
}
await browser.close();

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(pictures.length, 4);
const entries = [];
let offset = 6 + 16 * pictures.length;
pictures.forEach((data, i) => {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(icoSizes[i], 0);
  entry.writeUInt8(icoSizes[i], 1);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += data.length;
  entries.push(entry);
});
const icoPath = join(web, "app", "favicon.ico");
writeFileSync(icoPath, Buffer.concat([header, ...entries, ...pictures]));
console.log(`wrote ${icoPath}`);
