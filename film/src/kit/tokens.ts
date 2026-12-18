// Colours, gradients, grain and type copied from the app's design tokens
// (apps/web/design/tokens.ts). Nothing here is invented for the film.

export const color = {
  black: "#000000",
  white: "#FFFFFF",
  sky: "#ECF7FF",
  navy: "#000145",
  cyan: "#D7FEFE",
  blue: "#0372C9",
  groundBlue: "#0372C9",
  groundLilac: "#93A2D0",
  groundBand: "#DFEBF5",
  heritage: "#3D7A24",
  heritageGlow: "#A3E07A",
  danger: "#B3261E",
  dangerOnDark: "#FF8A80",
  night: "#15131D",
  nightText: "#8A879C",
} as const;

export const font = {
  latin: "Albert Sans",
  arabic: "Readex Pro",
} as const;

export const grain = {
  frequency: 0.85,
  tile: 180,
  opacityLight: 0.07,
  opacityDark: 0.12,
  opacityFold: 0.42,
} as const;

// ---------------------------------------------------------------------------
// The Welcome ground, as the app writes it, in points above the bottom edge.
// ---------------------------------------------------------------------------
const PALE_END = 469;
type FoldLight = { size: [string, number]; x: string; above: number; stops: string };

const foldShades: FoldLight[] = [
  { size: ["14%", 40], x: "0%", above: 266, stops: "rgba(16,20,80,0.7) 0%, rgba(16,20,80,0) 100%" },
  { size: ["12%", 44], x: "100%", above: 270, stops: "rgba(10,20,100,0.65) 0%, rgba(10,20,100,0) 100%" },
];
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
const foldLights: FoldLight[] = [
  { size: ["58%", 28], x: "40%", above: 260, stops: "rgba(96,62,196,0.55) 0%, rgba(96,62,196,0) 100%" },
  { size: ["76%", 110], x: "42%", above: 262, stops: "rgba(84,66,172,0.35) 0%, rgba(84,66,172,0) 100%" },
  { size: ["28%", 170], x: "0%", above: 300, stops: "rgba(122,104,176,0.42) 0%, rgba(122,104,176,0) 100%" },
  { size: ["42%", 190], x: "100%", above: 330, stops: "rgba(34,74,158,0.42) 0%, rgba(34,74,158,0) 100%" },
  { size: ["50%", 96], x: "45%", above: 440, stops: "rgba(226,236,250,0.38) 0%, rgba(226,236,250,0) 100%" },
];
const paleTop: Array<[string, number]> = [
  ["#A9F1F3", 0],
  ["#C4EDF4", 0.45],
  ["#C2E6F1", 0.8],
  ["#B6D7EA", 1],
];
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
const paleLights: Array<{ size: [string, string]; at: number; lift: string; stops: string }> = [
  { size: ["110%", "58%"], at: 1.2, lift: " - 58%", stops: "rgba(232,255,255,0.75) 0%, rgba(232,255,255,0) 100%" },
  { size: ["140%", "20%"], at: 0.8, lift: "", stops: "rgba(190,224,240,0.55) 0%, rgba(190,224,240,0) 100%" },
];

/**
 * The Welcome gradient. `k` scales every length given in points, so the fold
 * can sit a little higher or lower on the wide film frame than on a phone.
 */
export function welcomeGradient(k = 1): string {
  const px = (n: number) => `${Math.round(n * k * 100) / 100}px`;
  const paleSpace = `(100% - ${px(PALE_END)})`;
  const light = (l: FoldLight) =>
    `radial-gradient(${l.size[0]} ${px(l.size[1])} at ${l.x} calc(100% - ${px(l.above)}), ${l.stops})`;
  const dark = `linear-gradient(180deg, ${foldDark
    .map(([c, b]) => (b === 0 ? `${c} 100%` : `${c} calc(100% - ${px(b)})`))
    .join(", ")})`;
  const pale = paleLights.map(
    (l) => `radial-gradient(${l.size[0]} ${l.size[1]} at 50% calc(${paleSpace} * ${l.at}${l.lift}), ${l.stops})`,
  );
  const base = `linear-gradient(180deg, ${paleTop
    .map(([c, kk]) =>
      kk === 0 ? `${c} 0%` : kk === 1 ? `${c} calc(100% - ${px(PALE_END)})` : `${c} calc(${paleSpace} * ${kk})`,
    )
    .join(", ")}, ${foldStops.map(([c, b]) => `${c} calc(100% - ${px(b)})`).join(", ")})`;
  return [...foldShades.map(light), dark, ...foldLights.map(light), ...pale, base].join(", ");
}

export const gradient = {
  welcomeStreaks:
    "linear-gradient(111deg, " +
    [
      "rgba(240,248,255,0) 31.6%, rgba(240,248,255,0.12) 33.4%, rgba(240,248,255,0) 35.2%",
      "rgba(240,248,255,0) 35.8%, rgba(240,248,255,0.07) 37.0%, rgba(240,248,255,0) 38.2%",
      "rgba(240,248,255,0) 39.2%, rgba(240,248,255,0.13) 41.4%, rgba(240,248,255,0) 43.6%",
      "rgba(240,248,255,0) 43.6%, rgba(240,248,255,0.05) 44.6%, rgba(240,248,255,0) 45.6%",
      "rgba(240,248,255,0) 46.8%, rgba(240,248,255,0.1) 48.6%, rgba(240,248,255,0) 50.4%",
      "rgba(240,248,255,0) 51.8%, rgba(240,248,255,0.05) 53.2%, rgba(240,248,255,0) 54.6%",
      "rgba(240,248,255,0) 56.2%, rgba(240,248,255,0.05) 58.2%, rgba(240,248,255,0) 60.2%",
      "rgba(240,248,255,0) 62.0%, rgba(240,248,255,0.04) 63.4%, rgba(240,248,255,0) 64.8%",
    ].join(", ") +
    ")",
  homeTop: [
    "radial-gradient(70% 30% at 50% 100%, rgba(238,247,255,1) 0%, rgba(238,247,255,0) 100%)",
    "linear-gradient(90deg, rgba(0,20,120,0) 35%, rgba(0,32,160,0.42) 100%)",
    "linear-gradient(180deg, #000000 0%, #000000 35%, #00003A 44%, #1E2F78 56%, #6F85BC 66%, #95AAD3 72%, #A9C6EA 90%, #B2D1F0 100%)",
  ].join(", "),
  card: [
    "radial-gradient(40% 22% at 100% 85%, rgba(31,36,105,0.85) 0%, rgba(31,36,105,0) 100%)",
    "linear-gradient(180deg, #B1D8EA 0%, #A3CFE6 6%, #80B0D3 18%, #669CC6 26%, #4784B6 34%, #2869A2 42%, #0B4585 52%, #001F64 62%, #000045 70%, #00002A 78%, #000013 86%, #000000 94%, #151819 100%)",
  ].join(", "),
  ground: "linear-gradient(135deg, #0372C9 0%, #93A2D0 100%)",
  miniCard: "linear-gradient(160deg, #1D68A2 0%, #010038 70%, #000000 100%)",
  /** The calm pale ground: the app's sky colour rising to white. */
  sky: "linear-gradient(180deg, #FFFFFF 0%, #ECF7FF 58%, #DCEEFB 100%)",
} as const;
