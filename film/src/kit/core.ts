// Time, size and easing for the whole film. Every move is written in seconds,
// never in frames, so the same film can be rendered at many frames a second
// and the extra frames mixed down into real motion blur.
import React, { useContext } from "react";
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

type Clock = { toSeconds: (frame: number) => number; offset: number };
const ClockContext = React.createContext<Clock>({ toSeconds: (frame) => frame / FPS, offset: 0 });

/** Seconds since the start of the film, or of the enclosing Scene. */
export const useT = () => {
  const frame = useCurrentFrame();
  const { toSeconds, offset } = useContext(ClockContext);
  return toSeconds(frame) - offset;
};

/**
 * Renders `sub` pictures for every frame of the film, spread over the part
 * of the frame time in which a camera's shutter would be open (0.5 is a 180
 * degree shutter). Mixed down, they give real motion blur.
 */
export const Clock: React.FC<{ sub: number; shutter?: number; children: React.ReactNode }> = ({ sub, shutter = 0.5, children }) =>
  React.createElement(
    ClockContext.Provider,
    {
      value: {
        toSeconds: (frame: number) => (Math.floor(frame / sub) + (shutter * (frame % sub)) / sub) / FPS,
        offset: 0,
      },
    },
    children,
  );

/**
 * A stretch of the film. Inside it time starts at 0. It is drawn from `lead`
 * seconds before its start to `tail` seconds after its end, so neighbours
 * can overlap while one hands over to the other.
 */
export const Scene: React.FC<{ start: number; end: number; lead?: number; tail?: number; children: React.ReactNode }> = ({
  start,
  end,
  lead = 0,
  tail = 0,
  children,
}) => {
  const frame = useCurrentFrame();
  const clock = useContext(ClockContext);
  const t = clock.toSeconds(frame) - clock.offset;
  if (t < start - lead || t >= end + tail) return null;
  return React.createElement(ClockContext.Provider, { value: { toSeconds: clock.toSeconds, offset: clock.offset + start } }, children);
};

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// The app's own curves (apps/web/design/tokens.ts) and three for the camera.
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
  /** A fast whip that lands softly. */
  whip: Easing.bezier(0.7, 0, 0.1, 1),
  /** A long soft landing for big type. */
  settle: Easing.bezier(0.16, 1, 0.3, 1),
  linear: (x: number) => x,
} as const;

export type Curve = (x: number) => number;

/** Progress 0 to 1 of a move that starts at `start` and lasts `dur` seconds. */
export const prog = (t: number, start: number, dur: number, ease: Curve = curves.standard) =>
  ease(clamp01((t - start) / dur));

/** 0 to 1 and back: in from `a`, out before `b`. */
export const windowed = (t: number, a: number, b: number, fadeIn = 0.4, fadeOut = 0.3) =>
  Math.min(prog(t, a, fadeIn, curves.enter), 1 - prog(t, b - fadeOut, fadeOut, curves.leave));

/** A small repeatable random number from a seed. */
export const rand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Mixes two hex colours. */
export const mix = (a: string, b: string, k: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(lerp(v, pb[i], clamp01(k))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

/**
 * A slow push of the camera: everything inside grows from `from` to `to`
 * between two times, about a point of the frame. It keeps a held picture alive.
 */
export const Push: React.FC<{
  start: number;
  end: number;
  from?: number;
  to?: number;
  cx?: number;
  cy?: number;
  children: React.ReactNode;
}> = ({ start, end, from = 1, to = 1.04, cx = W / 2, cy = H / 2, children }) => {
  const t = useT();
  const k = lerp(from, to, clamp01((t - start) / (end - start)));
  return React.createElement(
    "div",
    { style: { position: "absolute", inset: 0, transform: `scale(${k})`, transformOrigin: `${cx}px ${cy}px` } },
    children,
  );
};

/** The scale of a Push at time t, for things that must line up with it. */
export const pushAt = (t: number, start: number, end: number, from = 1, to = 1.04) =>
  lerp(from, to, clamp01((t - start) / (end - start)));

/**
 * How a piece of text arrives. The renderer places text on whole pixels, so
 * a slow last stretch of a move would tick pixel by pixel. The move is
 * therefore over at 62 percent of the time, while the text is still soft,
 * and the rest of the time only brings it into focus.
 *   move: share of the travel still to go, 1 to 0
 *   soft: share of the blur still on, 1 to 0
 *   o: opacity
 */
export const arrive = (t: number, at: number, dur = 0.7) => {
  const u = clamp01((t - at) / dur);
  return {
    move: 1 - curves.rise(clamp01(u / 0.62)),
    soft: Math.pow(1 - u, 1.6),
    o: clamp01((t - at) / (dur * 0.4)),
    done: u >= 1,
  };
};

/** One move of the camera or of anything with several numbers: starts at `at`, lasts `dur`, ends on `to`. */
export type Move = { at: number; dur: number; to: number[]; ease?: Curve };

/** The value at time t of something that starts at `start` and makes the moves one after the other. */
export const track = (t: number, start: number[], moves: Move[]) => {
  let v = start;
  for (const m of moves) {
    if (t <= m.at) break;
    const k = prog(t, m.at, m.dur, m.ease ?? curves.glide);
    v = v.map((a, i) => lerp(a, m.to[i], k));
  }
  return v;
};

/** Share of the way of a whip that crosses a scene change at `at`: 0 before, 1 after. */
export const whipK = (t: number, at: number, dur = 0.6) => prog(t, at - dur / 2, dur, curves.whip);
