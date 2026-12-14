// Turns the design tokens into CSS custom properties, type classes and the
// JSON file the design docs read. Pure functions with type only imports, so
// design/build.mjs can run this file directly in Node.
import type { Token, TypeStyle, tokens as Tokens } from "./tokens";

type AllTokens = typeof Tokens;

/** camelCase to kebab-case; s12 style space keys become plain numbers. */
export function kebab(key: string): string {
  if (/^s\d+$/.test(key)) return key.slice(1);
  return key
    .replace(/([a-z])([A-Z0-9])/g, "$1-$2")
    .replace(/([0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();
}

const DEG_KEYS = new Set(["cardTilt", "stampTurn"]);

function unitFor(family: string, key: string, value: string): string {
  if (family === "duration") return `${value}ms`;
  if (family === "distance") return DEG_KEYS.has(key) ? `${value}deg` : `${value}px`;
  return value;
}

/** The grain tile: fractal noise in an SVG, used as a repeating image. */
export function grainImage(t: AllTokens): string {
  const tile = parseInt(t.grain.tile.value, 10);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${tile}' height='${tile}'>` +
    `<filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${t.grain.frequency.value}' numOctaves='2' stitchTiles='stitch'/>` +
    `<feColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.6 -0.3'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#g)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * The Welcome grain: the same noise as grey specks around middle grey, both
 * darker and lighter, fully opaque. In the soft-light blend middle grey
 * changes nothing, so the specks show most in the middle tones of the fold
 * and fade out in the black and the palest blue.
 */
export function grainImageFold(t: AllTokens): string {
  const tile = parseInt(t.grain.tile.value, 10);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${tile}' height='${tile}'>` +
    `<filter id='g' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='${t.grain.frequency.value}' numOctaves='2' stitchTiles='stitch'/>` +
    `<feColorMatrix values='1.8 0 0 0 -0.4 1.8 0 0 0 -0.4 1.8 0 0 0 -0.4 0 0 0 0 1'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#g)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function arabicLine(style: TypeStyle, leading: number): number {
  return Math.max(style.line, Math.round(style.size * leading));
}

export function renderCss(t: AllTokens): string {
  const lines: string[] = [];
  const families: Array<[string, Record<string, Token>]> = [
    ["color", t.color],
    ["gradient", t.gradient],
    ["grain", t.grain],
    ["grid", t.grid],
    ["space", t.space],
    ["size", t.size],
    ["radius", t.radius],
    ["shadow", t.shadow],
    ["layer", t.layer],
    ["ease", t.easing],
    ["duration", t.duration],
    ["distance", t.distance],
    ["scale", t.scale],
    ["opacity", t.opacity],
    ["mark", t.mark],
  ];
  lines.push("/* Generated from design/tokens.ts by design/build.mjs. Do not edit by hand. */");
  lines.push(":root {");
  for (const [family, group] of families) {
    for (const [key, token] of Object.entries(group)) {
      const unitFamily = family === "ease" ? "easing" : family;
      const value = unitFor(unitFamily, key, token.value);
      // A phone on its side has the notch at one edge. The page margin grows
      // to clear it, so text and buttons never sit under it. The safe area
      // names come from app/globals.css.
      const css =
        family === "space" && key === "pageMargin" ? `max(${value}, var(--safe-left), var(--safe-right))` : value;
      lines.push(`  --${family}-${kebab(key)}: ${css};`);
    }
  }
  lines.push(`  --grain-image: ${grainImage(t)};`);
  lines.push(`  --grain-image-fold: ${grainImageFold(t)};`);
  lines.push(`  --font-sans: ${t.font.stack.value};`);
  lines.push(`  --font-urdu: ${t.font.urduStack.value};`);
  lines.push(`  --arabic-leading: ${t.arabicLeading.value};`);
  for (const [key, style] of Object.entries(t.type) as Array<[string, TypeStyle]>) {
    const k = kebab(key);
    lines.push(`  --type-${k}-size: ${style.size}px;`);
    lines.push(`  --type-${k}-line: ${style.line}px;`);
    lines.push(`  --type-${k}-weight: ${style.weight};`);
  }
  lines.push("}");
  lines.push("");
  const leading = Number(t.arabicLeading.value);
  for (const [key, style] of Object.entries(t.type) as Array<[string, TypeStyle]>) {
    const k = kebab(key);
    const decl = [
      `font-size: ${style.size}px`,
      `line-height: ${style.line}px`,
      `font-weight: ${style.weight}`,
      `letter-spacing: ${style.tracking}em`,
    ];
    if (style.upper) decl.push("text-transform: uppercase");
    lines.push(`.type-${k} { ${decl.join("; ")}; }`);
    lines.push(
      `.type-${k}:lang(ar) { line-height: ${arabicLine(style, leading)}px; letter-spacing: 0; text-transform: none; }`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** A plain JSON copy of every token, for the docs and the design system. */
export function renderJson(t: AllTokens): string {
  const out: Record<string, unknown> = {};
  for (const [family, group] of Object.entries(t)) {
    if (family === "type") {
      out.type = Object.fromEntries(
        Object.entries(group as Record<string, TypeStyle>).map(([k, s]) => [kebab(k), s]),
      );
      continue;
    }
    if (family === "arabicLeading") {
      out["arabic-leading"] = group;
      continue;
    }
    out[family] = Object.fromEntries(
      Object.entries(group as Record<string, Token>).map(([k, v]) => [kebab(k), v]),
    );
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}
