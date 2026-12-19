// A finger touch on the live app, drawn where and when the capture machine
// touched the screen (src/data/touches.json, from each capture's own record).
// The brief asks for taps to show as a finger touch. The touch sits over the
// picture of the app and changes nothing in it.
import React from "react";
import data from "../data/touches.json";
import { clamp01 } from "./core";

type Touch = {
  k: "tap" | "press" | "drag";
  /** Second of the capture at which the finger touches. */
  t: number;
  x: number;
  y: number;
  /** How long the finger stays on the screen. */
  d: number;
  x2?: number;
  y2?: number;
  eased?: boolean;
};

const TOUCHES = data as unknown as Record<string, ReadonlyArray<Touch>>;

/** The finger comes down over this long before it touches. */
const DOWN = 0.1;
/** The finger lifts: its ring opens and fades over this long. */
const UP = 0.34;
/** A fingertip, in points of the screen: about the size of a touch target. */
const R = 22;

const inOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

/**
 * The touches of the capture `dir` at second `tc` of the capture, inside the
 * stretch that is shown (`from` to `to`, seconds of the capture). A tap or a
 * press is drawn only if it starts inside the stretch. A scroll that is already
 * under way when the stretch starts is drawn from there, fading in as the
 * stretch cuts in.
 */
export const Touches: React.FC<{
  dir: string;
  tc: number;
  from: number;
  to: number;
}> = ({ dir, tc, from, to }) => {
  const list = TOUCHES[dir];
  if (!list) return null;
  const drawn: React.ReactNode[] = [];
  list.forEach((e, n) => {
    const midway = e.k === "drag" && e.t < from - 0.02 && e.t + e.d > from;
    if ((e.t < from - 0.02 && !midway) || e.t > to) return;
    const s = tc - e.t;
    if (s < -DOWN || s > e.d + UP) return;
    let { x, y } = e;
    if (e.k === "drag" && e.x2 !== undefined && e.y2 !== undefined) {
      const p = clamp01(s / e.d);
      const q = e.eased ? inOut(p) : p;
      x += (e.x2 - e.x) * q;
      y += (e.y2 - e.y) * q;
    }
    let opacity = 1;
    let scale = 1;
    let fill = 1;
    if (midway && s <= e.d) {
      // Already scrolling as the stretch cuts in.
      opacity = clamp01((tc - from) / DOWN);
    } else if (s < 0) {
      // Coming down.
      const a = 1 + s / DOWN;
      opacity = a;
      scale = 1.22 - 0.22 * a;
    } else if (s > e.d) {
      // Lifting: the ring opens and fades, the fill goes first.
      const u = (s - e.d) / UP;
      opacity = Math.pow(1 - u, 1.6);
      scale = 1 + 0.5 * (1 - Math.pow(1 - u, 2));
      fill = 1 - clamp01(u * 2);
    }
    drawn.push(
      <div
        key={n}
        style={{
          position: "absolute",
          left: x - R,
          top: y - R,
          width: 2 * R,
          height: 2 * R,
          borderRadius: R,
          boxSizing: "border-box",
          border: "2px solid rgba(255, 255, 255, 0.92)",
          background: `rgba(120, 120, 120, ${0.42 * fill})`,
          boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.18)",
          opacity,
          transform: `scale(${scale})`,
        }}
      />,
    );
  });
  return drawn.length ? <>{drawn}</> : null;
};
