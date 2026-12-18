// The thread and its one stitch. The stitch is the Rawi mark
// (apps/web/design/mark.ts): it changes only by the angle of its diamond, its
// size and its opacity, in one flat colour. It is never turned, stretched,
// shaded or lit. The thread around it may travel and bend.
import React from "react";
import { evolvePath } from "@remotion/paths";

export const OPEN_ANGLE = 45;

/** The loudness rule of the app's voice meter: -55 dBFS flat, -12 dBFS open. */
export function angleForLoudness(rms: number, floorDb = -55, ceilingDb = -12): number {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  const level = Math.min(1, Math.max(0, (db - floorDb) / (ceilingDb - floorDb)));
  return OPEN_ANGLE * level;
}

const r = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The two paths of the stitch around (cx, cy), with a stroke `sw` wide. The
 * diamond is 8 strokes wide, as in the full mark. `armL` and `armR` are the
 * lengths of the flat thread on each side, measured from the diamond's tips.
 */
export function stitchPaths(cx: number, cy: number, sw: number, angle: number, armL: number, armR: number) {
  const d = 4 * sw;
  const lv = cx - d;
  const rv = cx + d;
  const rise = d * Math.tan((angle * Math.PI) / 180);
  const top = `M${r(lv - armL)} ${r(cy)}H${r(lv)}L${r(cx)} ${r(cy - rise)}L${r(rv)} ${r(cy)}H${r(rv + armR)}`;
  const bottom = `M${r(lv - 0.5 * sw)} ${r(cy)}H${r(lv)}L${r(cx)} ${r(cy + rise)}L${r(rv)} ${r(cy)}H${r(rv + 0.5 * sw)}`;
  return [top, bottom] as const;
}

type StitchProps = {
  cx: number;
  cy: number;
  /** Stroke width in px. */
  sw: number;
  /** Diamond angle in degrees, 0 (flat) to 45 (open). */
  angle: number;
  /** Flat thread on each side, from the diamond's tips. The mark itself has 5 strokes. */
  armL?: number;
  armR?: number;
  color?: string;
  opacity?: number;
};

/** The stitch, drawn inside an SVG. */
export const Stitch: React.FC<StitchProps> = ({ cx, cy, sw, angle, armL, armR, color = "#FFFFFF", opacity = 1 }) => {
  const [top, bottom] = stitchPaths(cx, cy, sw, angle, armL ?? 5 * sw, armR ?? 5 * sw);
  return (
    <g
      fill="none"
      stroke={color}
      strokeWidth={sw}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      strokeMiterlimit={8}
      opacity={opacity}
    >
      <path d={top} />
      <path d={bottom} />
    </g>
  );
};

type LineProps = {
  d: string;
  sw: number;
  color?: string;
  /** How much of the path is drawn, 0 to 1, from its start. */
  drawn?: number;
  /** Where the drawn part starts, 0 to 1 (to let the tail follow the head). */
  from?: number;
  opacity?: number;
  cap?: "butt" | "round" | "square";
};

/** A length of thread along any path, drawn on from its start. */
export const ThreadLine: React.FC<LineProps> = ({ d, sw, color = "#FFFFFF", drawn = 1, from = 0, opacity = 1, cap = "butt" }) => {
  if (drawn <= 0 || drawn <= from) return null;
  let dash: { strokeDasharray?: string; strokeDashoffset?: number } = {};
  if (drawn < 1 || from > 0) {
    const e = evolvePath(1, d);
    const total = parseFloat(String(e.strokeDasharray).split(" ")[0]);
    const a = total * from;
    const b = total * Math.min(1, drawn);
    dash = { strokeDasharray: `0 ${r(a)} ${r(b - a)} ${r(total)}`, strokeDashoffset: 0 };
  }
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={sw}
      strokeLinecap={cap}
      strokeLinejoin="round"
      opacity={opacity}
      {...dash}
    />
  );
};

/**
 * How hard the thread is ringing at time t, in px: a quiet hum, louder for a
 * moment after each pluck. A pluck is [second, size in px].
 */
export const ring = (t: number, plucks: ReadonlyArray<readonly [number, number]>, base = 1.2, decay = 0.8) => {
  let a = base;
  for (const [at, amp] of plucks) {
    if (t >= at) a += amp * Math.min(1, (t - at) / 0.05) * Math.exp(-(t - at) / decay);
  }
  return a;
};

/**
 * A length of thread from x0 to x1 that hums around the height y: two small
 * waves run along it in opposite directions, like a string that was touched.
 * `amp(x)` is the size of the wave at x in px. Only the thread hums. The
 * stitch never bends: keep `amp` at 0 where the thread meets it.
 */
export const humPath = (x0: number, x1: number, y: number, t: number, amp: (x: number) => number, step = 8) => {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / step));
  let d = "";
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const a = amp(x);
    const dy =
      a === 0
        ? 0
        : a * (0.62 * Math.sin(2 * Math.PI * (x / 236 - 1.1 * t)) + 0.38 * Math.sin(2 * Math.PI * (x / 392 + 0.83 * t) + 1.3));
    d += `${i === 0 ? "M" : "L"}${r(x)} ${r(y + dy)}`;
  }
  return d;
};

/** 0 at the edge of the stitch, 1 from `reach` px away: where the thread may hum. */
export const awayFrom = (x: number, left: number, right: number, reach = 160) => {
  const dist = Math.max(left - x, x - right);
  if (dist <= 0) return 0;
  const u = Math.min(1, dist / reach);
  return u * u * (3 - 2 * u);
};

/** A soft step of the thread from one height to another, between two places along it. */
export const stepY = (x: number, xa: number, xb: number, ya: number, yb: number) => {
  const u = Math.min(1, Math.max(0, (x - xa) / (xb - xa)));
  return ya + (yb - ya) * u * u * (3 - 2 * u);
};

/** The humming thread along a line whose height changes along the way. */
export const humLine = (x0: number, x1: number, yOf: (x: number) => number, t: number, amp: (x: number) => number, step = 8) => {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / step));
  let d = "";
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const a = amp(x);
    const dy =
      a === 0
        ? 0
        : a * (0.62 * Math.sin(2 * Math.PI * (x / 236 - 1.1 * t)) + 0.38 * Math.sin(2 * Math.PI * (x / 392 + 0.83 * t) + 1.3));
    d += `${i === 0 ? "M" : "L"}${r(x)} ${r(yOf(x) + dy)}`;
  }
  return d;
};
