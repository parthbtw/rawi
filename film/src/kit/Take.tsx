// A real time capture of the live app, shown frame for frame. The capture is
// kept as one picture per frame, so every picture of the film shows exactly
// one frame of the capture: nothing is blended, retimed or sped up. The only
// thing drawn over it is a finger touch where the capture machine touched the
// screen (kit/Touch.tsx), as the brief asks.
import React from "react";
import { Img, staticFile } from "remotion";
import { useT } from "./core";
import { SCREEN_H, SCREEN_W } from "./Phone";
import { Touches } from "./Touch";

type Props = {
  /** Folder under public/captures/takes. */
  dir: string;
  /** Number of frames in the folder, when the whole capture is there. */
  frames?: number;
  /** Second (of the scene) at which frame `first` is shown. It plays at its true speed from there. */
  at: number;
  /** Capture frames a second. */
  fps?: number;
  /** First and last frame of the stretch that is shown, by the capture's own frame numbers. */
  first?: number;
  last?: number;
};

export const takeFrame = (t: number, at: number, frames: number, fps = 60) =>
  Math.min(frames - 1, Math.max(0, Math.floor((t - at) * fps + 1e-6)));

export const Take: React.FC<Props> = ({ dir, frames, at, fps = 60, first = 0, last }) => {
  const t = useT();
  const end = last ?? (frames ?? 1) - 1;
  const i = Math.min(end, Math.max(first, first + Math.floor((t - at) * fps + 1e-6)));
  return (
    <div style={{ position: "relative", width: SCREEN_W, height: SCREEN_H }}>
      <Img src={staticFile(`captures/takes/${dir}/f${String(i).padStart(5, "0")}.jpg`)} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
      {/* Each finger touch of the capture, where and when it happened. */}
      <Touches dir={dir} tc={first / fps + (t - at)} from={first / fps} to={end / fps} />
    </div>
  );
};

/** A stretch of a capture: frames `first` to `last` of the folder `dir`, with `first` shown at second `at`. */
export type Stretch = { dir: string; first: number; last: number; at: number; fps?: number };

/** Several stretches one after the other, each cut in at its `at`. Inside a stretch nothing is retimed. */
export const Cuts: React.FC<{ list: ReadonlyArray<Stretch> }> = ({ list }) => {
  const t = useT();
  let now = list[0];
  for (const s of list) if (t >= s.at) now = s;
  return <Take dir={now.dir} first={now.first} last={now.last} at={now.at} fps={now.fps} />;
};

/** One still of the live app, as it was captured. */
export const Shot: React.FC<{ src: string; opacity?: number }> = ({ src, opacity = 1 }) => (
  <Img
    src={staticFile(`captures/stills/${src}`)}
    style={{ position: "absolute", left: 0, top: 0, width: SCREEN_W, height: SCREEN_H, display: "block", opacity }}
  />
);

/** The still that is on screen at `t`, from a list of [second it appears, file]. */
export const shotAt = (t: number, list: ReadonlyArray<readonly [number, string]>) => {
  let src = list[0][1];
  for (const [at, file] of list) if (t >= at) src = file;
  return src;
};
