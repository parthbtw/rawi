// WCAG 2 contrast for colour pairs, with see-through colours laid over
// their ground first. Used by the design tests.

export type Rgba = [r: number, g: number, b: number, a: number];

export function parseColour(value: string): Rgba {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const fn = value.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`Not a colour: ${value}`);
}

/** Lays `top` over an opaque `bottom`. */
export function over(top: string | Rgba, bottom: string | Rgba): Rgba {
  const t = typeof top === "string" ? parseColour(top) : top;
  const b = typeof bottom === "string" ? parseColour(bottom) : bottom;
  const a = t[3];
  return [t[0] * a + b[0] * (1 - a), t[1] * a + b[1] * (1 - a), t[2] * a + b[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Contrast ratio of text over a ground; a see-through text colour is laid over the ground. */
export function contrast(text: string | Rgba, ground: string | Rgba): number {
  const g = typeof ground === "string" ? parseColour(ground) : ground;
  const t = over(text, g);
  const [hi, lo] = [luminance(t), luminance(g)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
