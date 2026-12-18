// Scene 8, 2:40 to 2:56. Everything else the app does, one screen every half
// bar, then the same app in Arabic. Every screen is a capture of the live app.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, W, clamp01, curves, lerp, prog, useT } from "../kit/core";
import { Grain } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, restTurn } from "../kit/Phone";
import { ThreadLine } from "../kit/Thread";
import { Headline } from "../kit/Type";
import { color, font, gradient } from "../kit/tokens";

const ITEMS: Array<{ name: string; still: string }> = [
  { name: "Voice card", still: "en/card-voice-front.png" },
  { name: "Clip", still: "en/clip.png" },
  { name: "Stories", still: "en/home-tab-stories.png" },
  { name: "Search", still: "en/search-bisht.png" },
  { name: "Places", still: "en/home-tab-places.png" },
  { name: "Posters", still: "en/card-stall-poster.png" },
  { name: "Phrase of the day", still: "en/home-phrase-of-the-day.png" },
];
const HOME_EN = "en/home-top.png";
const HOME_AR = "ar/home-top.png";

const WALL_OUT = 7.0;
const TURN_AT = 9.0;
const LINE_AT = 11.0;
export const S8_THREAD_Y = 760;

const SPINE_X = 96;
const PILL_X = 152;
const PILL_Y0 = 96;
const PITCH = 126;
const PILL_H = 100;

const Screen: React.FC<{ still: string }> = ({ still }) => (
  <Img src={staticFile(`captures/stills/${still}`)} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
);

export const Scene8: React.FC = () => {
  const t = useT();
  const beat = Math.min(ITEMS.length - 1, Math.max(0, Math.floor(t)));
  const wallOut = prog(t, WALL_OUT, 0.5, curves.whip);

  // The phone nods to each new screen, then comes closer and turns to Arabic.
  const sinceBeat = t < WALL_OUT ? t - Math.floor(Math.max(0, t)) : t - WALL_OUT;
  const nod = 1 - prog(sinceBeat, 0, 0.55, curves.settle);
  const side = beat % 2 === 0 ? 1 : -1;
  const closer = prog(t, WALL_OUT, 1.0, curves.glide);
  const ppp = lerp(1.14, 1.5, closer) * (1 + 0.035 * nod * (t < WALL_OUT ? 1 : 0)) + 0.05 * clamp01((t - LINE_AT) / 5);
  // At rest the phone keeps a few degrees of turn. The screen changes to Arabic at the moment
  // the phone is seen exactly from its side.
  const rest = restTurn(t, 1, 2);
  const turn = 180 * prog(t, TURN_AT, 1.2, curves.whip) + rest.turnY;
  const arabic = turn >= 90;
  const turnY = (arabic ? turn - 180 : turn) + (t < WALL_OUT ? 13 * nod * side : 0);
  const ay = lerp(SCREEN_H / 2, 300, closer);
  const still = t < WALL_OUT ? ITEMS[beat].still : arabic ? HOME_AR : HOME_EN;

  // The thread: a spine down the left that every name hangs from, then the line under the last words.
  const spine = prog(t, -0.1, 0.6, curves.glide);
  const under = prog(t, LINE_AT - 0.4, 0.9, curves.glide);

  return (
    <AbsoluteFill style={{ backgroundImage: gradient.miniCard, backgroundColor: "#010038", opacity: prog(t, -0.5, 0.5, curves.linear) }}>
      <Grain kind="dark" />

      <div style={{ position: "absolute", inset: 0, transform: `translateX(${-wallOut * 1100}px)`, opacity: wallOut < 1 ? 1 : 0 }}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
          <ThreadLine d={`M${SPINE_X} -10V${H + 10}`} sw={10} color={color.white} drawn={spine} />
          {ITEMS.map((item, i) => {
            const k = prog(t, i, 0.3, curves.standard);
            const y = PILL_Y0 + i * PITCH + PILL_H / 2;
            return k > 0 ? <rect key={item.name} x={SPINE_X} y={y - 5} width={(PILL_X - SPINE_X) * k} height={10} fill={color.white} /> : null;
          })}
        </svg>
        {ITEMS.map((item, i) => {
          if (t < i) return null;
          const k = prog(t, i, 0.36, curves.whip);
          const now = i === beat && t < WALL_OUT;
          const fill = now ? 1 - prog(t, i + 0.82, 0.18, curves.linear) * 0 : 0;
          return (
            <div
              key={item.name}
              style={{
                position: "absolute",
                left: PILL_X,
                top: PILL_Y0 + i * PITCH,
                height: PILL_H,
                padding: "0 46px",
                borderRadius: PILL_H / 2,
                display: "flex",
                alignItems: "center",
                fontFamily: font.latin,
                fontSize: 54,
                fontWeight: 600,
                letterSpacing: "-0.02em",
                whiteSpace: "nowrap",
                color: fill > 0.5 ? color.black : color.white,
                background: fill > 0.5 ? color.white : "rgba(255,255,255,0)",
                boxShadow: "inset 0 0 0 3px #FFFFFF",
                opacity: clamp01((t - i) / 0.12),
                transform: `translateX(${(1 - k) * -150}px)`,
              }}
            >
              {item.name}
            </div>
          );
        })}
      </div>

      <Phone x={1430} y={556} ay={ay} ppp={ppp} turnY={turnY} turnX={rest.turnX + (t < WALL_OUT ? 3 * nod : 0)} on="dark">
        <Screen still={still} />
      </Phone>

      {/* The last line */}
      <div style={{ position: "absolute", left: 128, top: 430 }}>
        <Headline at={LINE_AT} size={112} color={color.white} accent={color.cyan} lines={[["And", "it", "all", "works"], ["in", { w: "Arabic", accent: true }, "too."]]} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={`M0 ${S8_THREAD_Y}H1010`} sw={10} color={color.white} drawn={under} />
      </svg>
    </AbsoluteFill>
  );
};
