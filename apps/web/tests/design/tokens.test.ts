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
    const [fullLight, fullHaze, fullLinear] = layers(welcome.value);
    const [plainLight, plainHaze, plainLinear] = layers(welcomePlain.value);
    // The same lights, measured from the bottom edge.
    expect(colours(plainLight)).toEqual(colours(fullLight));
    expect(colours(plainHaze)).toEqual(colours(fullHaze));
    expect(plainLight).toMatch(/ at left 50% bottom \d+px,/);
    expect(plainHaze).toMatch(/ at left 50% bottom \d+px,/);
    // The same stops, drawn from the bottom up.
    expect(plainLinear).toMatch(/^linear-gradient\(to top, /);
    expect(colours(plainLinear)).toEqual([...colours(fullLinear)].reverse());
    // The fold under the white text sits the same points above the bottom
    // edge in both, so the plain version keeps it on every screen height.
    const fold = [...fullLinear.matchAll(/(#[0-9A-F]{6}) calc\(100% - (\d+)px\)/gi)];
    const plainStops = new Map([...plainLinear.matchAll(/(#[0-9A-F]{6}) (\d+)px/gi)].map((m) => [m[1], Number(m[2])]));
    expect(fold).toHaveLength(6);
    for (const [, colour, points] of fold) expect(plainStops.get(colour)).toBe(Number(points));
    const css = readFileSync(join(web, "components", "ui", "Backdrop.module.css"), "utf8");
    const plain = css.indexOf("background: var(--gradient-welcome-plain);");
    const guard = css.indexOf("@supports (background-image: radial-gradient(10px 10px at 50% calc(100% - 10px)");
    const full = css.indexOf("background: var(--gradient-welcome);");
    expect(plain).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(plain);
    expect(full).toBeGreaterThan(guard);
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
