// Scene 7, 2:10 to 2:40. The Majlis: one phone listens, a whole room reads
// along, each in their own language. The stage ground. The phones show the
// live room; the lights of the room behind them are a drawing and stand for
// no number of people.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, rand, track, useT, whipK } from "../kit/core";
import { StageGround } from "../kit/Ground";
import { Phone } from "../kit/Phone";
import { Shot } from "../kit/Take";
import { ThreadLine, awayFrom, humLine, ring, stepY } from "../kit/Thread";
import { Enter, Headline, Label } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { scenes } from "../timeline";
import { S6_END_THREAD_Y } from "./Scene6";

const LEN = scenes.s7.end - scenes.s7.start;
export const S7_THREAD_Y = 640;
const SW = 9;
// The labels lie over the phones in this first cut, so they carry their own ground.
const BACKING = { background: "rgba(0,0,12,0.66)", padding: "8px 14px", borderRadius: 10 } as const;
const ROOM_AT = 8.0;
const LANG_AT = 18.0;

// The host's phone: [x, y, film px per point].
const HOST_START = [1440, 540, 1.25];
const HOST_MOVES: Move[] = [
  { at: ROOM_AT - 0.1, dur: 1.0, to: [330, 640, 0.9] },
  { at: LANG_AT - 0.1, dur: 1.0, to: [-420, 640, 1.1] },
];
// The three readers, left to right: English, Hindi, Urdu.
const READERS = [
  { name: "English.", x1: 830, x2: 420, delay: 0.0 },
  { name: "Hindi.", x1: 1250, x2: 960, delay: 0.3 },
  { name: "Urdu.", x1: 1670, x2: 1500, delay: 0.6 },
];

// The room: small lights in rows, drawn. Their places are fixed; a wave of light crosses them.
const LIGHTS = Array.from({ length: 9 * 34 }, (_, i) => {
  const row = Math.floor(i / 34);
  const col = i % 34;
  const depth = row / 8;
  const scale = lerp(0.55, 1.25, depth);
  return {
    x: 960 + (col - 16.5) * 62 * scale + (rand(i) - 0.5) * 10,
    y: lerp(250, 1010, Math.pow(depth, 1.25)) + (rand(i + 500) - 0.5) * 8,
    s: scale,
    phase: rand(i + 900),
  };
});

export const Scene7: React.FC = () => {
  const t = useT();
  const tf = t + scenes.s7.start;
  const slide = W * (1 - whipK(t, 0));
  const [hx, hy, hppp] = track(t, HOST_START, HOST_MOVES);
  const hostIn = prog(t, 0.15, 1.2, curves.settle);
  const room = prog(t, ROOM_AT, 1.2, curves.standard);
  const lang = prog(t, LANG_AT - 0.1, 1.0, curves.glide);

  const entry = lerp(S6_END_THREAD_Y, S7_THREAD_Y, prog(t, 0.05, 0.9, curves.settle));
  const yOf = (x: number) => stepY(x, 0, 560, entry, S7_THREAD_Y);
  const energy = ring(t, [[0.3, 6], [2.0, 5], [ROOM_AT, 6], [LANG_AT, 5], [LANG_AT + 1, 3], [LANG_AT + 2, 3]], 1.3, 0.8);
  const amp = (x: number) => energy * awayFrom(x, hx - 206 * hppp - 30, hx + 206 * hppp + 30, 200);

  return (
    <AbsoluteFill style={{ transform: slide ? `translateX(${slide}px)` : undefined }}>
      <StageGround />
      {/* The room of lights, a drawing */}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, opacity: room }}>
        {LIGHTS.map((l, i) => {
          // A wave of light leaves the host and crosses the room each time a line arrives.
          const reach = ((t - ROOM_AT) * 0.55 - l.phase * 0.12) % 2.0;
          const d = Math.hypot(l.x - 330, l.y - 640) / 1700;
          const hit = Math.exp(-Math.pow((d - reach) * 5, 2));
          const o = 0.2 + 0.7 * hit;
          return <rect key={i} x={l.x - 5 * l.s} y={l.y - 8 * l.s} width={10 * l.s} height={16 * l.s} rx={2.4 * l.s} fill={color.white} opacity={o} />;
        })}
      </svg>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <ThreadLine d={humLine(-W, W + 8, yOf, tf, amp)} sw={SW} color={color.white} />
      </svg>

      {/* The host */}
      <Phone x={hx} y={hy + (1 - hostIn) * 1300} ppp={hppp} on="dark">
        <Shot src="en/majlis-new.png" />
      </Phone>
      {/* The readers */}
      {t >= ROOM_AT &&
        READERS.map((r, i) => {
          const come = prog(t, ROOM_AT + r.delay, 1.1, curves.settle);
          return (
            <Phone key={i} x={lerp(r.x1, r.x2, lang) + (1 - come) * 1300} y={lerp(640, 770, lang)} ppp={lerp(0.9, 1.3, lang)} on="dark">
              <Shot src="en/majlis-join.png" />
            </Phone>
          );
        })}

      <div style={{ position: "absolute", left: 120, top: 380 }}>
        <Headline at={0.5} out={ROOM_AT - 0.6} size={150} color={color.white} accent={color.cyan} lines={[["One", { w: "voice.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 120, top: 84 }}>
        <Headline at={ROOM_AT + 0.6} out={LANG_AT - 0.6} size={92} color={color.white} accent={color.cyan} lines={[["A", "whole", "room", { w: "reads", accent: true }, { w: "along.", accent: true }]]} />
      </div>
      {READERS.map((r, i) => (
        <Enter key={i} at={LANG_AT + 0.5 + i} out={LEN - 0.9} dist={30} style={{ position: "absolute", left: r.x2 - 300, width: 600, top: 44, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 96, fontWeight: 600, letterSpacing: "-0.02em", color: i === 0 ? color.white : color.white, lineHeight: 1 }}>{r.name}</div>
        </Enter>
      ))}
      <Label at={2.0} out={LEN - 0.9} style={{ position: "absolute", left: 106, bottom: 52, ...BACKING }}>
        App screens: starting a Majlis room and joining it
      </Label>
      <Label at={ROOM_AT + 0.8} out={LEN - 0.9} style={{ position: "absolute", right: 106, bottom: 52, textAlign: "right", ...BACKING }}>
        The room of lights is a drawing.
      </Label>
    </AbsoluteFill>
  );
};
