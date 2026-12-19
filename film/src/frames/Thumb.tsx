// The film's thumbnail, drawn at 1920 x 1080 and scaled to 1280 x 720 for
// YouTube. The Welcome ground of the reveal, the name, and the phone with one
// frame of the real Listen take: the thread runs into the app's own mark.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, W } from "../kit/core";
import { WelcomeGround } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, phoneLeft } from "../kit/Phone";
import { ThreadLine } from "../kit/Thread";
import { color, font } from "../kit/tokens";
import "../kit/fonts";

const RAWI_AR = "\u0631\u0627\u0648\u064a";
/** Frame 734 of the live Listen take: two lines, each with its English, and the mark open. */
const TAKE_FRAME = "captures/takes/listen-b/f00734.jpg";
// The app's own mark on Listen: 199.6 points under the top of the screen, 148 / 18 points wide.
const MARK_Y_LISTEN = 199.6;

export const Thumb: React.FC = () => {
  const ppp = 1.3;
  const px = 1440;
  const screenTop = 70;
  const markY = screenTop + MARK_Y_LISTEN * ppp;
  const sw = Math.round((148 / 18) * ppp * 10) / 10;
  return (
    <AbsoluteFill>
      <WelcomeGround k={0.8} />
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={`M-10 ${markY}H${phoneLeft(px, ppp) + 4}`} sw={sw} color={color.black} />
      </svg>
      <Phone x={px} y={screenTop} ay={0} ppp={ppp} turnY={-4} on="light">
        <Img src={staticFile(TAKE_FRAME)} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
      </Phone>

      {/* The name, above the thread */}
      <div style={{ position: "absolute", left: 120, top: 34, display: "flex", alignItems: "baseline", gap: 64, whiteSpace: "nowrap" }}>
        <span style={{ fontFamily: font.latin, fontSize: 176, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1, color: color.black }}>
          Rawi
        </span>
        <span dir="rtl" lang="ar" style={{ fontFamily: font.arabic, fontSize: 176, fontWeight: 500, lineHeight: 1.1, color: color.black }}>
          {RAWI_AR}
        </span>
      </div>

      {/* The line from the app's Welcome screen, under the thread */}
      <div
        style={{
          position: "absolute",
          left: 124,
          top: 404,
          fontFamily: font.latin,
          fontSize: 100,
          fontWeight: 600,
          lineHeight: 1.06,
          letterSpacing: "-0.028em",
          color: color.black,
          whiteSpace: "nowrap",
        }}
      >
        Al Dhafra&rsquo;s voices,
        <br />
        <span style={{ color: color.blue }}>understood.</span>
      </div>

      {/* On the dark band */}
      <div
        style={{
          position: "absolute",
          left: 126,
          top: 872,
          fontFamily: font.latin,
          fontSize: 50,
          fontWeight: 500,
          letterSpacing: "-0.01em",
          color: color.white,
          whiteSpace: "nowrap",
        }}
      >
        Live captions for Emirati Arabic
      </div>
    </AbsoluteFill>
  );
};
