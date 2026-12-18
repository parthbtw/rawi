// Scene 4, 0:36 to 1:16. Listen, the heart of the film. Calm pale ground, the
// phone with the real app, and the thread running into the app's own mark.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, W, curves, lerp, prog, useT } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, phoneLeft } from "../kit/Phone";
import { ThreadLine } from "../kit/Thread";
import { Headline } from "../kit/Type";
import { color } from "../kit/tokens";

// The phone at rest in the first shot: whole, a little larger than the frame is tall.
const PPP = 1.25;
const PHONE_X = 1490;
const PHONE_Y = 548;
// On Welcome the app's own mark sits 244.8 points under the top of the screen,
// and its stroke is 148 / 18 points wide.
const MARK_Y_WELCOME = 244.8;
export const S4_THREAD_Y = Math.round(PHONE_Y + (MARK_Y_WELCOME - SCREEN_H / 2) * PPP);
export const S4_THREAD_SW = Math.round((148 / 18) * PPP * 10) / 10;

export const Scene4: React.FC = () => {
  const t = useT();
  // The ground arrives in a soft dissolve while scene 3 tilts up into its pale top.
  const arrive = prog(t, -0.45, 0.6, curves.linear);
  const phoneIn = prog(t, 0.2, 1.3, curves.settle);
  const py = lerp(H + 760, PHONE_Y, phoneIn);
  const turnY = lerp(-38, 0, prog(t, 0.2, 2.6, curves.settle));
  const turnX = lerp(16, 0, prog(t, 0.2, 2.2, curves.settle));
  const left = phoneLeft(PHONE_X, PPP) + 10;

  return (
    <AbsoluteFill style={{ opacity: arrive }}>
      <SkyGround poolX={PHONE_X} poolY={500} />
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={`M0 ${S4_THREAD_Y}H${lerp(W, left, phoneIn)}`} sw={S4_THREAD_SW} color={color.black} />
      </svg>
      <Phone x={PHONE_X} y={py} ppp={PPP} turnY={turnY} turnX={turnX} on="light">
        <Img src={staticFile("captures/stills/welcome-en.png")} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
      </Phone>
      <div style={{ position: "absolute", left: 128, top: 446 }}>
        <Headline
          at={0}
          out={10.5}
          size={138}
          color={color.black}
          accent={color.blue}
          lines={[["Someone", "speaks"], [{ w: "Emirati.", accent: true }]]}
        />
      </div>
    </AbsoluteFill>
  );
};
