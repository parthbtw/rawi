// The whole film: one timeline, eleven scenes, one thread.
import React from "react";
import { AbsoluteFill } from "remotion";
import { Clock, Scene, W, useT, whipK } from "./kit/core";
import "./kit/fonts";
import { Scene1 } from "./scenes/Scene1";
import { Scene2 } from "./scenes/Scene2";
import { Scene3 } from "./scenes/Scene3";
import { Scene4 } from "./scenes/Scene4";
import { Scene5 } from "./scenes/Scene5";
import { Scene6 } from "./scenes/Scene6";
import { Scene7 } from "./scenes/Scene7";
import { Scene8 } from "./scenes/Scene8";
import { Scene9 } from "./scenes/Scene9";
import { Scene10 } from "./scenes/Scene10";
import { Scene11 } from "./scenes/Scene11";
import { scenes } from "./timeline";

/** The two whips, 1:16 and 2:10, each carry the picture one frame width in 0.6 s. */
const WHIPS = [scenes.s5.start, scenes.s7.start];

/**
 * How far to smear the picture along a whip, in pixels. The whips are rendered
 * with 6 pictures a frame over a 180 degree shutter, so at full speed those
 * pictures lie about 23 px apart; a blur along the move of about half that
 * joins them into one smooth smear instead of a row of copies.
 */
const whipSmear = (t: number) => {
  const h = 1 / 480;
  let v = 0;
  for (const at of WHIPS) v = Math.max(v, (Math.abs(whipK(t + h, at) - whipK(t - h, at)) / (2 * h)) * W);
  return v / 1200;
};

/** The whole picture, smeared along a whip while it moves fast, and untouched at every other moment. */
const Whip: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const smear = whipSmear(useT());
  const on = smear >= 0.5;
  return (
    <>
      {on && (
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <defs>
            <filter id="whip-smear" x="-0.1" y="0" width="1.2" height="1" colorInterpolationFilters="sRGB">
              <feGaussianBlur stdDeviation={`${smear.toFixed(2)} 0`} />
            </filter>
          </defs>
        </svg>
      )}
      <AbsoluteFill style={{ filter: on ? "url(#whip-smear)" : undefined }}>{children}</AbsoluteFill>
    </>
  );
};

export const Film: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Whip>
      <Scene {...scenes.s1}>
        <Scene1 />
      </Scene>
      <Scene {...scenes.s2} tail={0.9}>
        <Scene2 />
      </Scene>
      <Scene {...scenes.s3} tail={1.05}>
        <Scene3 />
      </Scene>
      <Scene {...scenes.s4} lead={0.5} tail={0.35}>
        <Scene4 />
      </Scene>
      <Scene {...scenes.s5} lead={0.35} tail={0.55}>
        <Scene5 />
      </Scene>
      <Scene {...scenes.s6} lead={0.45} tail={0.35}>
        <Scene6 />
      </Scene>
      <Scene {...scenes.s7} lead={0.35}>
        <Scene7 />
      </Scene>
      <Scene {...scenes.s8} lead={0.5} tail={0.5}>
        <Scene8 />
      </Scene>
      <Scene {...scenes.s9} lead={0.45}>
        <Scene9 />
      </Scene>
      <Scene {...scenes.s10} lead={0.5}>
        <Scene10 />
      </Scene>
      <Scene {...scenes.s11}>
        <Scene11 />
      </Scene>
    </Whip>
  </AbsoluteFill>
);

/** The same film with `sub` pictures for every frame, for real motion blur. */
export const FilmSub: React.FC<{ sub: number }> = ({ sub }) => (
  <Clock sub={sub}>
    <Film />
  </Clock>
);
