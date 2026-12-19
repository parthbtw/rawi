// Scene 7, 2:10 to 2:40. The Majlis: one phone listens, a whole room reads
// along, each in their own language. The stage ground. The phones show one
// real room on the live app, filmed in one take from four windows on one
// clock (19 Dec 2026, 00:31 UTC): the host and three readers in English,
// Hindi and Urdu. All four play in step at their true speed, from capture
// second 31.0 at the start of the scene. They stop on the last frame before
// the third line arrives (its translation was written with a dash), and hold
// it. The lights of the room behind them are a drawing and stand for no
// number of people.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, rand, track, useT, whipK } from "../kit/core";
import { StageGround } from "../kit/Ground";
import { Phone, restTurn } from "../kit/Phone";
import { Take } from "../kit/Take";
import { ThreadLine, awayFrom, humLine, ring, stepY } from "../kit/Thread";
import { Enter, Headline, Label } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { scenes } from "../timeline";
import { S6_END_THREAD_Y } from "./Scene6";

const LEN = scenes.s7.end - scenes.s7.start;
export const S7_THREAD_Y = 640;
const SW = 9;
// The labels lie over the phones, so they carry their own ground.
const BACKING = { background: "rgba(0,0,12,0.66)", padding: "8px 14px", borderRadius: 10 } as const;
const ROOM_AT = 8.0;
const LANG_AT = 18.0;

// The live room: frames of the capture (60 a second), frame 1800 (capture second 30.0)
// shown at scene second -1.0, so scene second t shows capture second t + 31.0.
// Start listening is tapped at 2.16, the voice starts at 3.25, line 1 arrives at 10.78,
// line 2 at 12.60. Frame 2933 (capture 48.883 s) is the last one before line 3.
// The four takes are cut from /mnt/project-files/film/captures/motion with
//   python3 scripts/take.py f-majlis-<window>-2x.mp4 majlis-<window> 1800-2933
// for the windows host-en, reader-en, reader-hi and reader-ur.
const ROOM_FIRST = 1800;
const ROOM_LAST = 2933;
const ROOM_SHOWN_AT = -1.0;
/** The voice fed to the host's microphone (the same two Mixat clips as in scene 4). */
export const S7_VOICE_AT = 3.154;
/** The fed voice ends at 15.754 (its fade starts at 15.454); the label stays until it has gone. */
const VOICE_END = 15.8;

// The host's phone: [x, y, film px per point].
const HOST_START = [1440, 540, 1.25];
const HOST_MOVES: Move[] = [
  { at: ROOM_AT - 0.1, dur: 1.0, to: [330, 640, 0.9] },
  { at: LANG_AT - 0.1, dur: 1.0, to: [-420, 640, 1.1] },
];
// The three readers, left to right: English, Hindi, Urdu.
const READERS = [
  { name: "English.", dir: "majlis-reader-en", x1: 830, x2: 420, delay: 0.0 },
  { name: "Hindi.", dir: "majlis-reader-hi", x1: 1250, x2: 960, delay: 0.3 },
  { name: "Urdu.", dir: "majlis-reader-ur", x1: 1670, x2: 1500, delay: 0.6 },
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
  const hostRest = restTurn(t, -1, 2);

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
      <Phone x={hx} y={hy + (1 - hostIn) * 1300} ppp={hppp * (1 + 0.01 * t / 8)} turnY={hostRest.turnY} turnX={hostRest.turnX} on="dark">
        <Take dir="majlis-host-en" first={ROOM_FIRST} last={ROOM_LAST} at={ROOM_SHOWN_AT} />
      </Phone>
      {/* The readers */}
      {t >= ROOM_AT &&
        READERS.map((r, i) => {
          const come = prog(t, ROOM_AT + r.delay, 1.1, curves.settle);
          const rest = restTurn(t, i % 2 === 0 ? 1 : -1, 3 + i);
          // After the spread the three phones keep coming closer, slowly.
          const near = 0.04 * clamp01((t - LANG_AT - 1) / 10);
          return (
            <Phone key={i} x={lerp(r.x1, r.x2, lang) + (1 - come) * 1300} y={lerp(640, 770, lang)} ppp={lerp(0.9, 1.3, lang) + near} turnY={rest.turnY} turnX={rest.turnX} on="dark">
              <Take dir={r.dir} first={ROOM_FIRST} last={ROOM_LAST} at={ROOM_SHOWN_AT} />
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
      <Label at={1.0} out={LEN - 0.9} style={{ position: "absolute", left: 106, bottom: 52, ...BACKING }}>
        Live app: one real Majlis room, a host and three phone windows
      </Label>
      <Label at={S7_VOICE_AT} out={VOICE_END} style={{ position: "absolute", left: 106, bottom: 104, ...BACKING }}>
        Real Emirati speech, from the Mixat dataset
      </Label>
      <Label at={ROOM_AT + 0.8} out={LEN - 0.9} style={{ position: "absolute", right: 106, bottom: 52, textAlign: "right", ...BACKING }}>
        The room of lights is a drawing.
      </Label>
    </AbsoluteFill>
  );
};
