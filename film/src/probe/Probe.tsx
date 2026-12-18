// A test, not part of the film: does the phone move in fractions of a pixel?
import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { Phone, SCREEN_H, SCREEN_W } from "../kit/Phone";

export const Probe: React.FC = () => {
  const f = useCurrentFrame();
  const drift = f < 60;
  const y = drift ? 540 + 6 * (f / 60) : 118;
  const ppp = drift ? 1.6 : 1.6 + 0.0095 * ((f - 60) / 60);
  const ay = drift ? 422 : 199.6;
  return (
    <AbsoluteFill style={{ background: "#ECF7FF" }}>
      <Phone x={960} y={y} ay={ay} ppp={ppp} on="light">
        <Img src={staticFile("captures/takes/listen-main/f00300.jpg")} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
      </Phone>
    </AbsoluteFill>
  );
};
