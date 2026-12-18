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
