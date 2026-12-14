import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderCss, renderJson } from "@/design/css";
import { color, grid, tokens } from "@/design/tokens";
import { contrast, over } from "./contrast";

const web = join(__dirname, "..", "..");
const c = (name: keyof typeof color) => color[name].value;

describe("design tokens", () => {
  it("match the generated CSS and JSON files (run pnpm design:build after a change)", () => {
    expect(readFileSync(join(web, "app", "design-tokens.css"), "utf8")).toBe(renderCss(tokens));
    expect(readFileSync(join(web, "..", "..", "docs", "design", "tokens.json"), "utf8")).toBe(renderJson(tokens));
  });

  it("grow the page margin to clear the notch of a phone on its side", () => {
    expect(renderCss(tokens)).toContain(
      `--space-page-margin: max(${tokens.space.pageMargin.value}, var(--safe-left), var(--safe-right));`,
    );
    const globals = readFileSync(join(web, "app", "globals.css"), "utf8");
    expect(globals).toContain("--safe-left: env(safe-area-inset-left, 0px);");
    expect(globals).toContain("--safe-right: env(safe-area-inset-right, 0px);");
  });

  it("keep a plain welcome gradient for a browser that cannot read calc() in a gradient", () => {
    const { welcome, welcomePlain } = tokens.gradient;
    expect(welcome.value).toContain("calc(");
    expect(welcomePlain.value).not.toMatch(/calc\(|min\(|max\(|clamp\(/);
    const layers = (value: string) => value.split(/,\s*(?=(?:radial|linear)-gradient\()/);
    const colours = (layer: string) => layer.match(/#[0-9A-F]{6}|rgba\([^)]*\)/gi) ?? [];
    const full = layers(welcome.value);
    const plain = layers(welcomePlain.value);
    expect(plain).toHaveLength(full.length);
    // The fold lights: the same ellipse and colours, placed the same points
    // above the bottom edge.
    let lights = 0;
    full.forEach((layer, i) => {
      const at = layer.match(/^radial-gradient\(([^ ]+ \d+px) at ([\d.]+%) calc\(100% - (\d+)px\),/);
      if (!at) return;
      lights += 1;
      expect(plain[i].startsWith(`radial-gradient(${at[1]} at left ${at[2]} bottom ${at[3]}px,`)).toBe(true);
      expect(colours(plain[i])).toEqual(colours(layer));
    });
    expect(lights).toBeGreaterThanOrEqual(6);
    // The dark under the edge and the long gradient: every stop measured from
    // the bottom sits at the same points in both, drawn from the bottom up.
    const linear = (list: string[]) => list.filter((layer) => layer.startsWith("linear-gradient("));
    const [fullDark, fullBase] = linear(full);
    const [plainDark, plainBase] = linear(plain);
    for (const [f, p] of [
      [fullDark, plainDark],
      [fullBase, plainBase],
    ]) {
      expect(p).toMatch(/^linear-gradient\(to top, /);
      const stops = [...f.matchAll(/(#[0-9A-F]{6}|rgba\([^)]*\)) calc\(100% - (\d+)px\)/gi)];
      const plainStops = new Map([...p.matchAll(/(#[0-9A-F]{6}|rgba\([^)]*\)) (\d+)px/gi)].map((m) => [m[1], Number(m[2])]));
      expect(stops.length).toBeGreaterThanOrEqual(8);
      for (const [, colour, points] of stops) expect(plainStops.get(colour), colour).toBe(Number(points));
    }
    const css = readFileSync(join(web, "components", "ui", "Backdrop.module.css"), "utf8");
    const plainAt = css.indexOf("background: var(--gradient-welcome-plain);");
    const guard = css.indexOf("@supports (background-image: radial-gradient(10px 10px at 50% calc(100% - 10px)");
    const fullAt = css.indexOf("background: var(--gradient-welcome);");
    expect(plainAt).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(plainAt);
    expect(fullAt).toBeGreaterThan(guard);
  });

  it("keep the Welcome headline at 4.5:1 on the fold, with room for the grain", () => {
    // The long gradient under the headline, measured in points above the
    // bottom of the ground: up to 356 points, above the highest headline
    // with the drift at either end, white keeps 4.5:1 with a margin for the
    // grain's lighter specks. Chromium checks the whole screen at eight
    // sizes; this pins the colours.
    const base = tokens.gradient.welcome.value.split(/,\s*(?=(?:radial|linear)-gradient\()/).at(-1) ?? "";
    const stops = [...base.matchAll(/(#[0-9A-F]{6}) calc\(100% - (\d+)px\)/gi)].map((m) => [m[1], Number(m[2])] as const);
    const underHeadline = stops.filter(([, points]) => points <= 356);
    expect(underHeadline.length).toBeGreaterThanOrEqual(6);
    for (const [colour] of underHeadline) expect(contrast(c("white"), colour), colour).toBeGreaterThanOrEqual(4.8);
    // The fold edge sits just under the headline, about 235 points above the
    // screen's bottom edge on an 852 point phone (17 more on the ground).
    const dark = tokens.gradient.welcome.value.split(/,\s*(?=(?:radial|linear)-gradient\()/).find((l) => l.startsWith("linear-gradient(180deg, rgba("));
    expect(dark).toMatch(/^linear-gradient\(180deg, rgba\(42,42,132,0\) calc\(100% - 264px\), #2A2A84 calc\(100% - 254px\)/);
  });

  it("keep the Welcome streaks above the headline and the fine grid in the fold", () => {
    const { welcomeStreaks, welcomeStreaksMask } = tokens.gradient;
    // Streaks: plain points from the bottom, so no fallback is needed, and
    // nothing below 350 points, where the headline is.
    expect(welcomeStreaks.value).toMatch(/^linear-gradient\(111deg, /);
    expect(welcomeStreaksMask.value).not.toMatch(/calc\(/);
    expect(welcomeStreaksMask.value).toMatch(/^linear-gradient\(to top, rgba\(0,0,0,0\) 0px, rgba\(0,0,0,0\) 350px, /);
    // A very fine grid: 20 pixels on a 3x phone, dark hairlines.
    expect(grid.fine.value).toBe("6.6667px");
    expect(grid.lineFine.value).toMatch(/^rgba\(0,0,12,/);
    const css = readFileSync(join(web, "components", "ui", "Backdrop.module.css"), "utf8");
    expect(css).toContain("background-size: var(--grid-fine) var(--grid-fine);");
    expect(css).toContain("mask-image: var(--grid-fold-mask);");
    expect(css).toContain("mask-image: var(--gradient-welcome-streaks-mask);");
    // The Welcome grain wins over the dark grain's strength: it comes later.
    expect(css.indexOf(".grainFold {")).toBeGreaterThan(css.indexOf(".dark {"));
    expect(renderCss(tokens)).toContain("--grain-image-fold: url(");
  });

  it("let the fourth action tile run off the right edge on every phone", () => {
    // Width = (screen - margin - 3 gaps) / 3.555, between 100 and 116 px.
    const width = (screen: number) => Math.min(116, Math.max(100, (screen - 18 - 3 * 5.5) / 3.555));
    expect(tokens.size.tile.value).toBe(
      "clamp(100px, calc((100vw - var(--space-page-margin) - 3 * var(--space-tile-gap)) / 3.555), 116px)",
    );
    for (const screen of [360, 375, 390, 393, 412, 428, 430, 440]) {
      const w = width(screen);
      const fourthStart = 18 + 3 * (w + 5.5);
      expect(fourthStart, `${screen}`).toBeLessThan(screen);
      expect(fourthStart + w, `${screen}`).toBeGreaterThan(screen);
    }
    expect(width(390)).toBeCloseTo(100, 1);
  });

  it("say where every token is used", () => {
    for (const family of Object.values(tokens)) {
      if (typeof family !== "object" || family === null || "value" in family) continue;
      for (const [name, token] of Object.entries(family as Record<string, { value?: string; usage?: string }>)) {
        if (typeof token !== "object" || token === null || !("usage" in token)) continue;
        expect(token.usage, name).toMatch(/\S/);
      }
    }
  });
});

// Text and grounds as the components pair them. Every pair needs 4.5:1,
// the WCAG AA level for body text, including small labels.
const TEXT_PAIRS: Array<[label: string, text: string, ground: string]> = [
  ["body text on white", c("black"), c("white")],
  ["row subtitles", c("inkMuted"), c("white")],
  ["View all and hints", c("inkSoft"), c("white")],
  ["hints on the grey band", c("inkSoft"), c("band")],
  ["text on action tiles", c("inkSoft"), c("tile")],
  ["info row labels", c("inkLabel"), c("white")],
  ["list group labels", c("inkGroup"), c("white")],
  ["heritage counts and marks", c("heritage"), c("white")],
  ["success banner", c("heritage"), c("successTint")],
  ["errors on white", c("danger"), c("white")],
  ["error banner", c("danger"), c("dangerTint")],
  ["inactive tabs on black", c("nightTab"), c("black")],
  ["search placeholder on night", c("nightText"), c("night")],
  ["hints on black", c("nightText"), c("black")],
  ["white on night", c("white"), c("night")],
  ["heritage words on dark captions", c("heritageGlow"), c("black")],
  ["errors on dark", c("dangerOnDark"), c("black")],
  ["dark error banner", c("dangerOnDark"), "rgb(255 138 128 / 0.14)"],
  ["dark success banner", c("heritageGlow"), "rgb(163 224 122 / 0.14)"],
  ["translation on dark captions", "rgb(255 255 255 / 0.86)", c("black")],
  ["tall card small text on its pale top", c("navy"), c("blue200")],
  ["white on the navy under the big number", c("white"), c("navy")],
];

describe("contrast", () => {
  it.each(TEXT_PAIRS)("%s keeps 4.5:1", (_, text, ground) => {
    // See-through grounds sit on black in the dark banners.
    const solid = ground.startsWith("rgb(") ? over(ground, c("black")) : ground;
    expect(contrast(text, solid)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps white text on the tall card's example label at 4.5:1 over the palest top", () => {
    expect(contrast(c("white"), over("rgb(0 0 0 / 0.5)", c("blue200")))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps stage captions readable on the palest corner of the ground", () => {
    // Palest spot: the lilac corner under a band, under the navy glass panel.
    const pale = over(`rgb(223 235 245 / ${grid.bandOpacity.value})`, c("groundLilac"));
    const panel = over("rgb(1 0 69 / 0.72)", pale);
    expect(contrast(c("white"), panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast("rgb(255 255 255 / 0.86)", panel)).toBeGreaterThanOrEqual(4.5);
  });

  it("gives the focus ring 3:1 against its ground", () => {
    expect(contrast(c("focus"), c("white"))).toBeGreaterThanOrEqual(3);
    expect(contrast(c("focusOnDark"), c("black"))).toBeGreaterThanOrEqual(3);
  });
});
