// Drawings of the logo files, favicon and app icons, built from the mark's
// geometry (design/mark.ts) and the colours in design/tokens.ts.
// design/write-icons.mjs writes them to disk; tests check that the files still
// match. Type only imports, like css.ts, so Node can run this file directly:
// the caller passes the two modules in.
import type * as MarkModule from "./mark";
import type { MarkVariant } from "./mark";
import type * as TokenModule from "./tokens";

type Stop = [colour: string, offset: number];

/** The colour stops of a CSS linear-gradient, as [colour, offset 0 to 1]. */
export function gradientStops(css: string): Stop[] {
  return [...css.matchAll(/(#[0-9A-Fa-f]{6})\s+(\d+(?:\.\d+)?)%/g)].map((m) => [m[1], Number(m[2]) / 100]);
}

/** Every drawing, from the mark module and the token module. */
export function makeIcons(markModule: typeof MarkModule, tokenModule: typeof TokenModule) {
  const { MARK_SHAPES, markPaths, markSvg, OPEN_ANGLE } = markModule;
  const { color, gradient, grid } = tokenModule;
  function stopTags(list: Stop[]): string {
    return list.map(([c, o]) => `<stop offset="${o}" stop-color="${c}"/>`).join("");
  }

  /** The mark as a group of strokes, centred on (cx, cy) and `width` wide. */
  function markGroup(options: { variant?: MarkVariant; width: number; cx: number; cy: number; ink: string }): string {
    const { variant = "full", width, cx, cy, ink } = options;
    const shape = MARK_SHAPES[variant];
    const s = width / shape.width;
    const [top, bottom] = markPaths(shape, OPEN_ANGLE);
    const x = cx - width / 2;
    return (
      `<g transform="translate(${x} ${cy}) scale(${s})" fill="none" stroke="${ink}" stroke-width="1" ` +
      `stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="8"><path d="${top}"/><path d="${bottom}"/></g>`
    );
  }

  /**
   * The app icon: the icon ground (deep blue down to black) and the white mark.
   * `markShare` is the mark's width as a share of the icon. `radius` rounds the
   * corners of the favicon; app icons stay square because the phone cuts its
   * own shape.
   */
  function iconSvg(options: {
    size: number;
    markShare: number;
    variant?: MarkVariant;
    radius?: number;
    title?: string;
  }): string {
    const { size, markShare, variant = "full", radius = 0, title = "Rawi" } = options;
    const g = stopTags(gradientStops(gradient.appIcon.value));
    const mark = markGroup({ variant, width: size * markShare, cx: size / 2, cy: size / 2, ink: color.white.value });
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${title}">` +
      `<title>${title}</title>` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${g}</linearGradient></defs>` +
      `<rect width="${size}" height="${size}" rx="${radius}" fill="url(#g)"/>${mark}</svg>`
    );
  }

  /**
   * The ground pattern: the ground gradient, the mark blown up until its
   * strokes are wide bands, and thin grid lines. The same drawing as
   * StageGround in components/ui.
   */
  function groundSvg(width = 1920, height = 1080): string {
    const list = gradientStops(gradient.ground.value);
    // CSS 135deg: the gradient runs to the bottom right, and its ends pass
    // through the corners.
    const angle = (135 * Math.PI) / 180;
    const dx = Math.sin(angle);
    const dy = -Math.cos(angle);
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    const [x1, y1, x2, y2] = [width / 2 - dx * half, height / 2 - dy * half, width / 2 + dx * half, height / 2 + dy * half].map(
      (n) => Math.round(n * 10) / 10,
    );
    const shape = MARK_SHAPES.full;
    const [top, bottom] = markPaths(shape, OPEN_ANGLE);
    const cell = Number.parseFloat(grid.size.value) * 2;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
      `<title>Rawi ground pattern</title>` +
      `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stopTags(list)}</linearGradient>` +
      `<pattern id="grid" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">` +
      `<path d="M0 0.5H${cell}M0.5 0V${cell}" fill="none" stroke="${grid.lineGround.value}" stroke-width="1"/></pattern></defs>` +
      `<rect width="${width}" height="${height}" fill="url(#g)"/>` +
      `<svg viewBox="${shape.width / 2 - 8} -4.5 16 9" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice">` +
      // Opacity on the whole group, so the bands do not darken where they meet.
      `<g opacity="${grid.bandOpacity.value}" fill="none" stroke="${color.groundBand.value}" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="8">` +
      `<path d="${top}"/><path d="${bottom}"/></g></svg>` +
      `<rect width="${width}" height="${height}" fill="url(#grid)"/></svg>`
    );
  }

  /** Mark width as a share of each icon. Maskable keeps the mark well inside the 80 percent safe circle. */
  const ICON_MARK_SHARE = { app: 0.62, maskable: 0.5, apple: 0.6, favicon: 0.84, favicon16: 0.94 } as const;

  /** Vector favicon: the small mark, so its strokes stay thick at 16 px. */
  const FAVICON_SVG = iconSvg({ size: 32, markShare: ICON_MARK_SHARE.favicon, variant: "small", radius: 7 });

  /** The 16 px favicon picture, drawn on its own grid so the strokes land on pixels. */
  const FAVICON_16_SVG = iconSvg({ size: 16, markShare: ICON_MARK_SHARE.favicon16, variant: "small", radius: 3 });

  const APP_ICON_SVG = iconSvg({ size: 1024, markShare: ICON_MARK_SHARE.app });
  const MASKABLE_ICON_SVG = iconSvg({ size: 1024, markShare: ICON_MARK_SHARE.maskable });
  const APPLE_ICON_SVG = iconSvg({ size: 1024, markShare: ICON_MARK_SHARE.apple });

  /** The logo files in docs/design/logo, by file name. */
  const LOGO_FILES: Record<string, string> = {
    "rawi-mark.svg": markSvg({ color: color.black.value }),
    "rawi-mark-white.svg": markSvg({ color: color.white.value }),
    "rawi-mark-small.svg": markSvg({ variant: "small", color: color.black.value }),
    "rawi-mark-small-white.svg": markSvg({ variant: "small", color: color.white.value }),
    "rawi-mark-folded.svg": markSvg({ angle: 0, color: color.black.value, title: "Rawi, folded" }),
    "rawi-app-icon.svg": APP_ICON_SVG,
    "rawi-app-icon-maskable.svg": MASKABLE_ICON_SVG,
    "rawi-ground.svg": groundSvg(),
  };

  return {
    iconSvg,
    groundSvg,
    ICON_MARK_SHARE,
    FAVICON_SVG,
    FAVICON_16_SVG,
    APP_ICON_SVG,
    MASKABLE_ICON_SVG,
    APPLE_ICON_SVG,
    LOGO_FILES,
  };
}
