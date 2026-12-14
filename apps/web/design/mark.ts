// Geometry of the Rawi mark: one stitch of a woven thread. A long thread
// with one diamond on it. Silence folds the diamond into a flat line; a
// voice opens it until its sides stand at 45 degrees.
//
// Units are stroke widths: the stroke is 1. The full mark is 18 wide with a
// diamond 8 wide; the small mark (14 to 31 pt) is 11 wide with a diamond 6
// wide, so its strokes stay thick enough to read. Ends are square, corners
// are mitred, and the mark is one flat colour.

export type MarkVariant = "full" | "small";

export type MarkShape = {
  /** Width in stroke widths. */
  width: number;
  /** Half width of the diamond in stroke widths. */
  diamond: number;
};

export const MARK_SHAPES: Record<MarkVariant, MarkShape> = {
  full: { width: 18, diamond: 4 },
  small: { width: 11, diamond: 3 },
};

/** Marks drawn narrower than this many CSS px use the small shape. */
export const SMALL_MARK_BELOW = 32;

export const OPEN_ANGLE = 45;

/** Height of the mark's box in stroke widths, wide enough for the open diamond. */
export function markHeight(shape: MarkShape): number {
  return 2 * shape.diamond + Math.SQRT2 + 0.2;
}

/** Height over width of the open mark, for layout. */
export function markAspect(variant: MarkVariant): number {
  const shape = MARK_SHAPES[variant];
  return markHeight(shape) / shape.width;
}

/**
 * The mark as two stroked SVG paths at a given angle in degrees. Draw them
 * with stroke-width 1, butt caps and miter joins. The view box is
 * `0 -h/2 width h` with h from markHeight.
 */
export function markPaths(shape: MarkShape, angle = OPEN_ANGLE): [string, string] {
  const { width, diamond } = shape;
  const cx = width / 2;
  const lv = cx - diamond;
  const rv = cx + diamond;
  const rise = diamond * Math.tan((angle * Math.PI) / 180);
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const top = `M0 0H${r(lv)}L${r(cx)} ${r(-rise)}L${r(rv)} 0H${r(width)}`;
  const bottom = `M${r(lv - 0.5)} 0H${r(lv)}L${r(cx)} ${r(rise)}L${r(rv)} 0H${r(rv + 0.5)}`;
  return [top, bottom];
}

/** A complete standalone SVG of the mark, for files and icons. */
export function markSvg(options: {
  variant?: MarkVariant;
  angle?: number;
  color?: string;
  title?: string;
}): string {
  const { variant = "full", angle = OPEN_ANGLE, color = "#000000", title = "Rawi" } = options;
  const shape = MARK_SHAPES[variant];
  const h = markHeight(shape);
  const [top, bottom] = markPaths(shape, angle);
  const vb = `0 ${-h / 2} ${shape.width} ${h}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${title}">` +
    `<title>${title}</title>` +
    `<g fill="none" stroke="${color}" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="8">` +
    `<path d="${top}"/><path d="${bottom}"/></g></svg>`
  );
}

/**
 * Maps a loudness (RMS of samples between -1 and 1) to the mark's angle.
 * Quieter than the floor stays flat; louder than the ceiling opens fully.
 */
export function angleForLoudness(rms: number, floorDb = -55, ceilingDb = -12): number {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  const level = Math.min(1, Math.max(0, (db - floorDb) / (ceilingDb - floorDb)));
  return OPEN_ANGLE * level;
}
