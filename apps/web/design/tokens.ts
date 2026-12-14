// The design system's single source of truth. Every colour, gradient,
// grain, type style, space, radius, shadow and motion value used by the
// app lives here. `pnpm design:build` turns this file into
// app/design-tokens.css (CSS custom properties) and docs/design/tokens.json.
// Never hard code one of these values in a component: use the CSS variable.

export type Token = { readonly value: string; readonly usage: string };

const t = (value: string, usage: string): Token => ({ value, usage });

// ---------------------------------------------------------------------------
// Colour
// Text pairs are checked in tests/design/tokens.test.ts (4.5:1 or more).
// ---------------------------------------------------------------------------
export const color = {
  black: t("#000000", "Icons, text and selected outlines on light surfaces; the mark on pale ground"),
  white: t("#FFFFFF", "Sheets, keys of light surfaces; text and the mark on dark surfaces"),
  inkMuted: t("#58585A", "Row subtitles on white"),
  inkSoft: t("#65686F", "Links such as View all, hints on white, tiles and the grey band"),
  inkLabel: t("#55516A", "Labels in info rows"),
  inkGroup: t("#6B6B6E", "Group labels in lists, such as Today"),
  inkDisabled: t("#A4A9B0", "Disabled labels and icons on light surfaces (no contrast rule)"),
  night: t("#15131D", "Search field and dark controls on black"),
  nightText: t("#8A879C", "Placeholder and hint text on night and black"),
  nightLine: t("#151E2E", "Hairline under the tabs on black"),
  nightTab: t("#7C7D92", "Inactive tab text on black"),
  nightGrabber: t("#2A2F40", "Sheet grabber on black"),
  tile: t("#F6F8FE", "Action tiles"),
  tilePressed: t("#E9EEF9", "Action tiles while pressed"),
  lightPressed: t("#E6EBF3", "White pill buttons while pressed"),
  darkPressed: t("#23232B", "Black pill buttons while pressed"),
  pillCurrent: t("#EEF2F8", "The current item in the floating pill"),
  iconTile: t("#F3F3F3", "Icon tiles in list rows"),
  band: t("#EEF0F6", "The grey band behind cards on entry screens"),
  key: t("#F8FAFB", "Keypad keys"),
  outline: t("#E6EAF4", "Outline of pills and cards that are not chosen"),
  pagerDot: t("#AFB2B8", "Pager dots that are not active"),
  heritage: t("#3D7A24", "Heritage word counts and marks on white"),
  heritageGlow: t("#A3E07A", "Heritage words lit up on dark captions"),
  danger: t("#B3261E", "Errors on light surfaces"),
  dangerTint: t("#FDE9E7", "Ground of error banners and the error icon on light surfaces"),
  successTint: t("#EEF6E9", "Ground of success banners on light surfaces"),
  dangerOnDark: t("#FF8A80", "Errors on dark surfaces"),
  focus: t("#1F58C9", "Keyboard focus ring on light surfaces"),
  focusOnDark: t("#8FB4FF", "Keyboard focus ring on dark surfaces"),
  navy: t("#000145", "Deep blue under the big number on Home"),
  blue900: t("#010038", "Darkest blue of the tall card"),
  blue800: t("#014687", "Deep blue of the tall card and the app icon"),
  blue700: t("#1D68A2", "Middle blue of the tall card"),
  blue500: t("#5190BE", "Light middle blue of the tall card"),
  blue300: t("#7EB4D4", "Pale blue of the tall card"),
  blue200: t("#A3CFE6", "Top of the tall card"),
  cyan100: t("#D7FEFE", "Top of the Welcome gradient"),
  violet700: t("#4B3C98", "Violet fold of the Welcome gradient"),
  violet300: t("#9C9ECB", "Light violet above the fold"),
  sheetHeaderTop: t("#21235D", "Top of the header behind a tall card"),
  sheetHeaderBottom: t("#139BD9", "Bottom of the header behind a tall card, just above the hard edge"),
  groundBlue: t("#0372C9", "Stage ground, top left"),
  groundLilac: t("#93A2D0", "Stage ground, bottom right"),
  groundBand: t("#DFEBF5", "Wide bands of the stage ground, made from the mark"),
  sky: t("#ECF7FF", "Palest blue where Home meets the white sheet"),
} as const;

// ---------------------------------------------------------------------------
// The Welcome ground. Its fold sits around the headline: a sharp edge just
// under the headline, with violet rising around the two lines, unevenly, and
// pale blue with light streaks above. Everything from the fold down is
// placed in points above the bottom edge of the ground, because the text is
// placed from the bottom too. While the ground drifts it reaches 2 percent
// below the screen, 17 points on an 852 point phone, and these numbers
// include that. The pale top fills whatever height is left.
//
// The headline keeps 4.5:1, grain included: the ground behind it stays at a
// relative luminance of 0.17 or less up to 356 points, above the highest
// headline (Arabic on two lines on a narrow phone) with the drift at either
// end.
// Each layer is written twice from the lists below: with calc() for every
// browser that reads it, and plain, in points from the bottom as the ground
// falls on an 852 point screen, for one that does not.
// ---------------------------------------------------------------------------

/** The pale top ends this many points above the bottom of the ground. */
const PALE_END = 469;

type FoldLight = {
  /** Width as a percentage of the ground, and height in points. */
  size: [string, number];
  /** Centre across the ground. */
  x: string;
  /** Centre in points above the bottom of the ground. */
  above: number;
  stops: string;
};

// Top first. The edge shades and the dark below the edge lie over the
// violet, so the edge stays sharp and rises a little at both sides.
const foldShades: FoldLight[] = [
  { size: ["14%", 40], x: "0%", above: 266, stops: "rgba(16,20,80,0.7) 0%, rgba(16,20,80,0) 100%" },
  { size: ["12%", 44], x: "100%", above: 270, stops: "rgba(10,20,100,0.65) 0%, rgba(10,20,100,0) 100%" },
];

/** Below the edge: navy to black, as [colour, points above the bottom]. */
const foldDark: Array<[string, number]> = [
  ["rgba(42,42,132,0)", 264],
  ["#2A2A84", 254],
  ["#1A2672", 242],
  ["#142364", 226],
  ["#10204A", 212],
  ["#0D1D3E", 187],
  ["#0B1A36", 167],
  ["#020D1B", 99],
  ["#000409", 57],
  ["#000000", 0],
];

// Under the dark: the rim of light along the edge, the violet dome around the
// headline, a muted violet glow climbing the left side, deeper blue on the
// right, and the brighter haze where the streaks gather above the headline.
const foldLights: FoldLight[] = [
  { size: ["58%", 28], x: "40%", above: 260, stops: "rgba(96,62,196,0.55) 0%, rgba(96,62,196,0) 100%" },
  { size: ["76%", 110], x: "42%", above: 262, stops: "rgba(84,66,172,0.35) 0%, rgba(84,66,172,0) 100%" },
  { size: ["28%", 170], x: "0%", above: 300, stops: "rgba(122,104,176,0.42) 0%, rgba(122,104,176,0) 100%" },
  { size: ["42%", 190], x: "100%", above: 330, stops: "rgba(34,74,158,0.42) 0%, rgba(34,74,158,0) 100%" },
  { size: ["50%", 96], x: "45%", above: 440, stops: "rgba(226,236,250,0.38) 0%, rgba(226,236,250,0) 100%" },
];

/** The pale top, as [colour, share of the pale height from the top]. */
const paleTop: Array<[string, number]> = [
  ["#A9F1F3", 0],
  ["#C4EDF4", 0.45],
  ["#C2E6F1", 0.8],
  ["#B6D7EA", 1],
];

/** From the end of the pale top down to the edge: [colour, points above the bottom]. */
const foldStops: Array<[string, number]> = [
  ["#A9C5E1", 440],
  ["#98B0D6", 415],
  ["#8597C8", 392],
  ["#6F7BB7", 372],
  ["#626DAB", 356],
  ["#5D65A6", 330],
  ["#5A5DA6", 300],
  ["#504CA0", 280],
  ["#483C98", 264],
  ["#3F318F", 254],
  ["#3B2C8C", 240],
];

// The two pale lights of the top half: a bright one behind the mark, and a
// haze band under it. They are placed by the pale height, so a short screen
// gets them higher, with no hard edge.
const paleLights: Array<{ size: [string, string]; at: number; lift: string; stops: string; plainHeight: number }> = [
  { size: ["110%", "58%"], at: 1.2, lift: " - 58%", stops: "rgba(232,255,255,0.75) 0%, rgba(232,255,255,0) 100%", plainHeight: 494 },
  { size: ["140%", "20%"], at: 0.8, lift: "", stops: "rgba(190,224,240,0.55) 0%, rgba(190,224,240,0) 100%", plainHeight: 170 },
];

const PLAIN_HEIGHT = 852;
const paleSpace = `(100% - ${PALE_END}px)`;
const plainPale = PLAIN_HEIGHT - PALE_END;

function welcomeLayers(plain: boolean): string {
  const light = (l: FoldLight) =>
    plain
      ? `radial-gradient(${l.size[0]} ${l.size[1]}px at left ${l.x} bottom ${l.above}px, ${l.stops})`
      : `radial-gradient(${l.size[0]} ${l.size[1]}px at ${l.x} calc(100% - ${l.above}px), ${l.stops})`;
  const dark = plain
    ? `linear-gradient(to top, ${[...foldDark].reverse().map(([c, b]) => `${c} ${b}px`).join(", ")})`
    : `linear-gradient(180deg, ${foldDark.map(([c, b]) => (b === 0 ? `${c} 100%` : `${c} calc(100% - ${b}px)`)).join(", ")})`;
  const pale = paleLights.map((l) => {
    if (plain) {
      // The centre as it falls on an 852 point screen, from the bottom.
      const fromTop = plainPale * l.at - (l.lift ? (PLAIN_HEIGHT * 58) / 100 : 0);
      return `radial-gradient(${l.size[0]} ${l.plainHeight}px at left 50% bottom ${Math.round(PLAIN_HEIGHT - fromTop)}px, ${l.stops})`;
    }
    return `radial-gradient(${l.size[0]} ${l.size[1]} at 50% calc(${paleSpace} * ${l.at}${l.lift}), ${l.stops})`;
  });
  const base = plain
    ? `linear-gradient(to top, ${[...foldStops].reverse().map(([c, b]) => `${c} ${b}px`).join(", ")}, ${[...paleTop]
        .reverse()
        .map(([c, k]) => `${c} ${Math.round(PLAIN_HEIGHT - plainPale * k)}px`)
        .join(", ")})`
    : `linear-gradient(180deg, ${paleTop
        .map(([c, k]) => (k === 0 ? `${c} 0%` : k === 1 ? `${c} calc(100% - ${PALE_END}px)` : `${c} calc(${paleSpace} * ${k})`))
        .join(", ")}, ${foldStops.map(([c, b]) => `${c} calc(100% - ${b}px)`).join(", ")})`;
  return [...foldShades.map(light), dark, ...foldLights.map(light), ...pale, base].join(", ");
}

// ---------------------------------------------------------------------------
// Gradients (CSS images). Layers are listed top first.
// ---------------------------------------------------------------------------
export const gradient = {
  welcome: t(
    welcomeLayers(false),
    "Welcome: pale cyan top, a violet fold around the headline with a sharp edge under it, navy to black below. Placed in points above the bottom edge",
  ),
  welcomePlain: t(
    welcomeLayers(true),
    "Welcome without calc(), for a browser that cannot read calc() inside a gradient: the same layers in points from the bottom edge, as they fall on an 852 point screen",
  ),
  welcomeStreaks: t(
    [
      "linear-gradient(111deg",
      "rgba(240,248,255,0) 31.6%, rgba(240,248,255,0.12) 33.4%, rgba(240,248,255,0) 35.2%",
      "rgba(240,248,255,0) 35.8%, rgba(240,248,255,0.07) 37.0%, rgba(240,248,255,0) 38.2%",
      "rgba(240,248,255,0) 39.2%, rgba(240,248,255,0.13) 41.4%, rgba(240,248,255,0) 43.6%",
      "rgba(240,248,255,0) 43.6%, rgba(240,248,255,0.05) 44.6%, rgba(240,248,255,0) 45.6%",
      "rgba(240,248,255,0) 46.8%, rgba(240,248,255,0.1) 48.6%, rgba(240,248,255,0) 50.4%",
      "rgba(240,248,255,0) 51.8%, rgba(240,248,255,0.05) 53.2%, rgba(240,248,255,0) 54.6%",
      "rgba(240,248,255,0) 56.2%, rgba(240,248,255,0.05) 58.2%, rgba(240,248,255,0) 60.2%",
      "rgba(240,248,255,0) 62.0%, rgba(240,248,255,0.04) 63.4%, rgba(240,248,255,0) 64.8%",
    ].join(", ") + ")",
    "Light streaks on Welcome between the mark and the headline, tilted like light from the upper right, strongest on the left",
  ),
  welcomeStreaksMask: t(
    "linear-gradient(to top, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 350px, rgba(0,0,0,0.35) 390px, rgba(0,0,0,0.75) 450px, #000000 500px, #000000 580px, rgba(0,0,0,0.5) 640px, rgba(0,0,0,0) 720px)",
    "Where the Welcome streaks show: from just above the headline up to the mark, in points above the bottom of the ground",
  ),
  homeTop: t(
    [
      "radial-gradient(70% 30% at 50% 100%, rgba(238,247,255,1) 0%, rgba(238,247,255,0) 100%)",
      "linear-gradient(90deg, rgba(0,20,120,0) 35%, rgba(0,32,160,0.42) 100%)",
      "linear-gradient(180deg, #000000 0%, #000000 35%, #00003A 44%, #1E2F78 56%, #6F85BC 66%, #95AAD3 72%, #A9C6EA 90%, #B2D1F0 100%)",
    ].join(", "),
    "Home and Listen: black top deepening to blue, palest where the sheet starts; the right side stays deeper",
  ),
  card: t(
    [
      "radial-gradient(40% 22% at 100% 85%, rgba(31,36,105,0.85) 0%, rgba(31,36,105,0) 100%)",
      "linear-gradient(180deg, #B1D8EA 0%, #A3CFE6 6%, #80B0D3 18%, #669CC6 26%, #4784B6 34%, #2869A2 42%, #0B4585 52%, #001F64 62%, #000045 70%, #00002A 78%, #000013 86%, #000000 94%, #151819 100%)",
    ].join(", "),
    "The tall Voice card: pale blue top to black, a violet hint at the right edge",
  ),
  sheetHeader: t(
    "linear-gradient(180deg, #21235D 0%, #139BD9 100%)",
    "Header behind a tall card, ending in a hard edge to white",
  ),
  dusk: t(
    "radial-gradient(130% 62% at 50% 0%, rgba(255,152,92,0.95) 0%, rgba(246,124,146,0.5) 48%, rgba(246,124,146,0) 100%)",
    "Sunrise and sunset light over a gradient: amber at the top fading to rose, laid on in the color blend mode",
  ),
  night: t(
    "linear-gradient(180deg, #121848 0%, #262C68 100%)",
    "Night over a gradient: deep blue, laid on with multiply, so black stays black and pale parts darken",
  ),
  ground: t(
    "linear-gradient(135deg, #0372C9 0%, #93A2D0 100%)",
    "Stage and presentation ground under the mark bands and grid lines",
  ),
  miniCard: t(
    "linear-gradient(160deg, #1D68A2 0%, #010038 70%, #000000 100%)",
    "Small Voice cards on Home",
  ),
  appIcon: t(
    "linear-gradient(180deg, #1D68A2 0%, #014687 35%, #010038 75%, #000000 100%)",
    "App icon and favicon background",
  ),
} as const;

// ---------------------------------------------------------------------------
// Grain and grid
// ---------------------------------------------------------------------------
export const grain = {
  frequency: t("0.85", "Base frequency of the noise that makes the film grain"),
  tile: t("180px", "Size of one grain tile"),
  opacityLight: t("0.07", "Grain strength on pale gradients"),
  opacityDark: t("0.12", "Grain strength on dark gradients"),
  opacityFold: t("0.42", "Strength of the Welcome grain, specks darker and lighter than middle grey"),
  blend: t("soft-light", "Blend mode of the grain layer"),
} as const;

export const grid = {
  size: t("24px", "Cell size of the stage ground's grid, which draws a line every two cells"),
  fine: t("6.6667px", "Cell size of the very fine grid on Welcome: 20 pixels on a 3x phone screen"),
  lineFine: t(
    "rgba(0,0,12,0.3)",
    "Line of the very fine grid: dark, so it shows most in the middle tones of the fold and fades into the black",
  ),
  lineFineWidth: t("0.5px", "Width of a line of the very fine grid: one pixel on a 2x screen"),
  foldMask: t(
    "linear-gradient(to top, #000000 0px, #000000 252px, rgba(0,0,0,0.3) 322px, rgba(0,0,0,0.2) 342px, rgba(0,0,0,0.1) 402px, rgba(0,0,0,0.05) 442px, rgba(0,0,0,0) 540px)",
    "Where the fine grid shows on Welcome: faint in the pale blue, stronger through the fold, full below the edge. Points above the bottom edge of the screen",
  ),
  lineGround: t("rgba(255,255,255,0.18)", "Grid line on the stage ground"),
  bandOpacity: t("0.42", "Opacity of the mark bands on the stage ground"),
} as const;

// ---------------------------------------------------------------------------
// Type
// ---------------------------------------------------------------------------
export const font = {
  latin: t("Albert Sans", "Latin text, numbers and capitals"),
  arabic: t("Readex Pro", "Arabic captions and Arabic interface text"),
  stack: t(
    'var(--font-albert-sans), var(--font-readex-pro), system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif',
    "Default stack: Latin first, Arabic for Arabic letters, system fonts for other scripts",
  ),
  urduStack: t(
    '"Noto Nastaliq Urdu", "Noto Naskh Arabic", "Geeza Pro", "Segoe UI", serif',
    "Urdu lines. Readex Pro has no Urdu letters, so it is left out to keep joining intact",
  ),
} as const;

// Type styles: size and line height in px (1 px = 1 pt on a phone), weight,
// tracking in em and case. Arabic text uses the same sizes with arabicLeading.
export type TypeStyle = {
  readonly size: number;
  readonly line: number;
  readonly weight: number;
  readonly tracking: number;
  readonly upper?: boolean;
  readonly usage: string;
};

const ty = (
  size: number,
  line: number,
  weight: number,
  tracking: number,
  usage: string,
  upper = false,
): TypeStyle => ({ size, line, weight, tracking, usage, upper });

export const type = {
  display: ty(30, 31, 600, -0.005, "Welcome headline, in capitals", true),
  title1: ty(25, 30, 500, -0.01, "Centred titles of entry screens such as New Voice card"),
  title2: ty(17, 22, 600, 0, "Sheet titles such as Stories and Card info"),
  numberXl: ty(42, 46, 400, -0.01, "The big rolling number on Home"),
  numberL: ty(38, 42, 400, -0.045, "The rolling number under a tall card"),
  numberEntry: ty(41, 46, 400, -0.01, "The huge number on entry screens such as the recording time"),
  body: ty(15, 20, 500, 0, "Row titles, info values and labels"),
  bodyLong: ty(15.5, 21.5, 400, 0, "Sentences such as the one under the Welcome headline"),
  button: ty(16, 20, 500, 0, "Pill and text button labels"),
  field: ty(14, 18, 400, 0, "Search field text and placeholder"),
  link: ty(13.5, 18, 500, 0, "View all and other small links"),
  group: ty(13, 16, 500, 0, "Group labels in lists"),
  small: ty(12, 16, 400, 0, "Row subtitles and helper text"),
  caps: ty(10, 12, 600, 0.06, "Tile and tab labels, in capitals", true),
  tabCount: ty(17, 20, 600, 0, "Counts in the Home tabs"),
  key: ty(24, 28, 400, 0, "Keypad digits"),
  caption: ty(28, 45, 400, 0, "Live and saved captions (Arabic)"),
  captionTranslation: ty(17, 24, 400, 0, "The chosen language under each caption line"),
  word: ty(44, 62, 500, 0, "A heritage word in large Arabic on its word sheet"),
  stageCaption: ty(64, 102, 400, 0, "Captions on the stage at 1920 by 1080"),
  stageTranslation: ty(36, 50, 400, 0, "The translated line on the stage"),
} as const;

export const arabicLeading = t("1.6", "Line height for Arabic text that has no style of its own");

// ---------------------------------------------------------------------------
// Space, size, radius, shadow, layers
// ---------------------------------------------------------------------------
export const space = {
  s2: t("2px", "Hairline gaps"),
  s4: t("4px", "Tight gaps inside a control"),
  s6: t("6px", "Gap between keys and small parts"),
  s8: t("8px", "Gap between an icon and its label"),
  s10: t("10px", "Inset of icons inside action tiles"),
  s12: t("12px", "Small padding"),
  s16: t("16px", "Inset of text on a tall card"),
  s18: t("18px", "Page margin on a phone"),
  s20: t("20px", "Space between related blocks"),
  s24: t("24px", "Space between sections"),
  s28: t("28px", "Sheet title from the sheet top"),
  s32: t("32px", "Large gaps"),
  s48: t("48px", "Space above a primary button"),
  s64: t("64px", "Space between screen parts on the stage"),
  pageMargin: t("18px", "Left and right margin of every phone screen; it grows to clear the notch when the phone is on its side"),
  tileGap: t("5.5px", "Gap between action tiles"),
  tabGap: t("25px", "Gap between Home tabs"),
  pillGap: t("5px", "Gap between outlined pills"),
  keyGap: t("7px", "Gap between keypad keys"),
} as const;

export const size = {
  hitMin: t("44px", "Smallest touch target"),
  control: t("48px", "Height of pill buttons"),
  field: t("36px", "Height of the search field (its touch target is 44)"),
  icon: t("17px", "Interface icons"),
  tabIcon: t("28px", "Round icons in the Home tabs"),
  tile: t(
    "clamp(100px, calc((100vw - var(--space-page-margin) - 3 * var(--space-tile-gap)) / 3.555), 116px)",
    "Width of an action tile: 100 px on phones up to 390 points wide, growing on wider ones up to 116 px, so the fourth tile always runs off the right edge. From 390 points up, a little under half of it is past the edge",
  ),
  tileHeight: t("84px", "Height of an action tile"),
  tileIcon: t("21px", "Black icon square inside an action tile"),
  rowIcon: t("36px", "Icon tile in a list row"),
  rowPitch: t("65px", "Distance from one list row to the next"),
  infoRowPitch: t("39px", "Distance from one info row to the next"),
  miniCard: t("57px", "Width of a small Voice card"),
  miniCardHeight: t("35px", "Height of a small Voice card"),
  addButton: t("36px", "Round plus button next to small cards"),
  tallCard: t("264px", "Width of the tall Voice card"),
  tallCardHeight: t("388px", "Height of the tall Voice card"),
  grabber: t("92px", "Width of a sheet grabber"),
  grabberHeight: t("4px", "Height of a sheet grabber"),
  pager: t("24px", "Width of the active pager pill"),
  pagerHeight: t("7px", "Height of pager dots and pill"),
  pill: t("161px", "Width of the floating pill"),
  pillHeight: t("44px", "Height of the floating pill"),
  outlinedPill: t("140px", "Width of an outlined choice pill"),
  outlinedPillHeight: t("46px", "Height of an outlined choice pill"),
  key: t("115px", "Width of a keypad key on a 390 point phone"),
  keyHeight: t("48px", "Height of a keypad key"),
  markWelcome: t("148px", "The mark on Welcome, 38 percent of the screen width"),
  markCard: t("150px", "The mark on a tall card"),
  markPill: t("22px", "The mark in the floating pill"),
  markTiny: t("14px", "The mark on a small card"),
  markShort: t("64px", "The mark meter on a screen shorter than 500 px, such as a phone on its side"),
} as const;

export const radius = {
  mini: t("4px", "Small Voice cards and icon squares in tiles"),
  key: t("6px", "Keypad keys, white cards in the grey band"),
  tile: t("6.5px", "Action tiles"),
  iconTile: t("10px", "Icon tiles in list rows"),
  sheet: t("15px", "Top corners of sheets"),
  card: t("20px", "Tall Voice cards"),
  pill: t("999px", "Pills, fields, round buttons"),
} as const;

export const shadow = {
  pill: t("0 8px 24px rgba(10,22,60,0.16), 0 1px 3px rgba(10,22,60,0.08)", "Floating pill"),
  tileIcon: t("0 3px 6px rgba(0,0,0,0.28)", "Black icon square inside an action tile"),
  card: t("0 28px 44px -14px rgba(0,22,80,0.50)", "Tall Voice card"),
  sheet: t("0 -10px 30px rgba(0,0,0,0.22)", "Sheets that rise over a page"),
  key: t("0 1px 0 rgba(10,22,60,0.06)", "Keypad keys"),
} as const;

export const layer = {
  base: t("0", "Page content"),
  header: t("10", "Sticky headers"),
  sheet: t("40", "Sheets and their scrim"),
  pill: t("50", "Floating pill"),
  live: t("60", "The live Majlis pill"),
  toast: t("70", "Toasts and banners"),
  ring: t("90", "The tap ring"),
} as const;

// ---------------------------------------------------------------------------
// Motion. One shared set for every screen. Durations in ms, distances in px,
// angles in degrees. Reduced motion keeps opacity and colour changes and drops
// travel, scale, rotation and blur.
// ---------------------------------------------------------------------------
export const easing = {
  standard: t("cubic-bezier(0.2, 0, 0, 1)", "General state changes"),
  enter: t("cubic-bezier(0.19, 0.53, 0.41, 0.89)", "Welcome text and buttons rising with a soft stop"),
  rise: t("cubic-bezier(0, 0.4, 0, 1)", "Rows arriving on Home: fast, then slow"),
  riseLate: t("cubic-bezier(0.09, 0.01, 0, 1)", "Later rows, which start slower"),
  leave: t("cubic-bezier(0.5, 0, 0.75, 0)", "Things that leave: they speed up"),
  sheet: t("cubic-bezier(0.32, 0.13, 0.12, 1.08)", "Sheets: slow, fast, slow, with a slight settle"),
  markOpen: t("cubic-bezier(0.16, 1, 0.3, 1)", "The mark opening: most of the angle at once, then a long settle"),
  roll: t("cubic-bezier(0.2, 0.7, 0.1, 1)", "Digits rolling into place"),
  breathe: t("cubic-bezier(0.45, 0, 0.55, 1)", "The loading mark opening and folding"),
  press: t("cubic-bezier(0.3, 0, 0.2, 1)", "Press and release of controls"),
  fly: t("cubic-bezier(0.45, 0, 0.2, 1)", "A heritage word flying to the passport icon: a slow lift, then a quick landing"),
} as const;

export const duration = {
  press: t("80", "A control going down under the finger"),
  quick: t("160", "Colour and opacity changes"),
  swap: t("240", "Language swap and the sliding underline"),
  tapRing: t("300", "The tap ring growing and fading after release"),
  leave: t("320", "Welcome leaving; the mark folding"),
  enter: t("620", "Welcome arriving"),
  rows: t("650", "Home rows arriving"),
  stagger: t("45", "Delay between rows that arrive one after another"),
  markOpen: t("720", "The mark opening fully"),
  markFade: t("250", "The mark fading in as it opens"),
  roll: t("430", "A number rolling to a new value"),
  rollLong: t("830", "The number under a tall card rolling"),
  sheet: t("850", "A sheet rising"),
  cardFlip: t("600", "A Voice card flipping to its QR code"),
  morph: t("500", "A small card growing into the tall card; a story row opening into its player"),
  qrDraw: t("700", "A new QR code drawing itself from one corner to the other"),
  captionWord: t("180", "One caption word going from blurred to sharp"),
  captionWordGap: t("60", "Delay between caption words"),
  heritageFly: t("700", "A new heritage word flying to the passport icon"),
  stamp: t("460", "A passport stamp pressing in with a small turn"),
  keyPop: t("160", "A typed digit popping in"),
  caretBlink: t("1060", "One on and off of the caret in a code field"),
  shake: t("400", "A wrong code shaking"),
  breathe: t("1600", "One open and fold of the loading mark"),
  drift: t("24000", "One slow drift of a living gradient"),
} as const;

export const distance = {
  enterRise: t("60", "Welcome text and buttons rise this far"),
  leaveDrop: t("30", "Welcome text drops this far as it leaves"),
  rowsRise: t("80", "Home rows start this far below"),
  pageSink: t("17", "The page behind a sheet sinks this far"),
  cardTravel: t("230", "Card row travel per card in the carousel"),
  cardTilt: t("5", "Tilt in degrees of cards beside the centre card"),
  stampTurn: t("12", "Turn in degrees of a passport stamp as it presses in"),
  enterBlur: t("8", "Blur in px of text before it settles"),
  captionBlur: t("6", "Blur in px of a caption word before it settles"),
  ringStart: t("24", "Tap ring radius as the finger lands"),
  ringPress: t("14", "Tap ring radius while pressed"),
  ringEnd: t("36", "Tap ring radius as it fades"),
  shake: t("8", "Sideways travel of a shake"),
} as const;

export const scale = {
  markFrom: t("0.86", "The mark grows from this scale as it opens"),
  markLeave: t("0.92", "The mark shrinks to this scale as it folds away"),
  press: t("0.97", "Controls while pressed"),
  keyPop: t("1.18", "A digit pops from this scale"),
  stampFrom: t("1.5", "A passport stamp starts this large, above the page"),
  stampSquash: t("0.94", "A passport stamp at the moment it presses down"),
} as const;

export const opacity = {
  pageDim: t("0.55", "The page behind a sheet dims to this"),
  disabled: t("0.4", "Disabled controls"),
  addFill: t("0.18", "Fill of the round plus button on dark"),
  ringFill: t("0.12", "Fill inside the tap ring"),
  dusk: t("0.8", "Strongest sunrise and sunset light over a gradient"),
  night: t("0.55", "Strongest night over a gradient"),
} as const;

// The mark (logo) itself: geometry in stroke widths, and its motion.
export const mark = {
  width: t("18", "Mark width in stroke widths"),
  diamond: t("4", "Half width of the diamond in stroke widths"),
  smallWidth: t("11", "Width of the small mark (drawn narrower than 32 pt) in stroke widths"),
  smallDiamond: t("3", "Half width of the small diamond in stroke widths"),
  openAngle: t("45", "Angle of the diamond sides when fully open"),
  foldAngle: t("0", "Angle when folded: a flat line, which is silence"),
  breatheMin: t("6", "Smallest angle while loading"),
  meterFloor: t("-55", "Loudness in dBFS that keeps the mark flat"),
  meterCeiling: t("-12", "Loudness in dBFS that opens the mark fully"),
  meterAttack: t("50", "Time in ms the meter takes to follow a louder voice"),
  meterRelease: t("250", "Time in ms the meter takes to fall back"),
} as const;

export const tokens = {
  color,
  gradient,
  grain,
  grid,
  font,
  type,
  arabicLeading,
  space,
  size,
  radius,
  shadow,
  layer,
  easing,
  duration,
  distance,
  scale,
  opacity,
  mark,
} as const;

/** Reads a numeric motion or mark token, for code that animates in JS. */
export function num(token: Token): number {
  return Number(token.value);
}
