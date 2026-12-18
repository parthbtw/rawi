// Time, size and easing for the whole film. Every move is written in seconds
// so a frame can be asked for between two frames (for real motion blur).
import { Easing, useCurrentFrame } from "remotion";

export const FPS = 60;
export const W = 1920;
export const H = 1080;
export const SECONDS = 240;
export const TOTAL_FRAMES = SECONDS * FPS;

/** The beat grid: 120 beats a minute, four beats to a bar, a bar is 2 s. */
export const BEAT = 0.5;
export const BAR = 2;
/** Start time in seconds of a bar, counted from 1. */
export const bar = (n: number, beat = 1) => (n - 1) * BAR + (beat - 1) * BEAT;

/** Seconds since the start of the film (or of the enclosing Sequence). */
export const useT = () => useCurrentFrame() / FPS;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// The app's own curves (apps/web/design/tokens.ts) and two for the camera.
export const curves = {
  standard: Easing.bezier(0.2, 0, 0, 1),
  enter: Easing.bezier(0.19, 0.53, 0.41, 0.89),
  rise: Easing.bezier(0, 0.4, 0, 1),
  leave: Easing.bezier(0.5, 0, 0.75, 0),
  markOpen: Easing.bezier(0.16, 1, 0.3, 1),
  roll: Easing.bezier(0.2, 0.7, 0.1, 1),
  breathe: Easing.bezier(0.45, 0, 0.55, 1),
  fly: Easing.bezier(0.45, 0, 0.2, 1),
  /** Camera moves: slow out, slow in. */
  glide: Easing.bezier(0.65, 0, 0.35, 1),
  /** Fast whip that lands softly. */
  whip: Easing.bezier(0.7, 0, 0.1, 1),
  linear: (x: number) => x,
} as const;

export type Curve = (x: number) => number;

/** Progress 0 to 1 of a move that starts at `start` and lasts `dur` seconds. */
export const prog = (t: number, start: number, dur: number, ease: Curve = curves.standard) =>
  ease(clamp01((t - start) / dur));

/** 1 while t is inside [a, b), with soft edges of `fade` seconds on both sides. */
export const windowed = (t: number, a: number, b: number, fadeIn = 0.4, fadeOut = 0.3) =>
  Math.min(prog(t, a, fadeIn, curves.enter), 1 - prog(t, b - fadeOut, fadeOut, curves.leave));

/** A small repeatable random number from a seed. */
export const rand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
