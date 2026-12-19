// Scene 7, 2:10 to 2:40. The Majlis: one phone listens, a whole room reads
// along, each in their own language. The stage ground. The phones show one
// real room on the live app, filmed in one take from five windows on one
// clock (19 Dec 2026, 00:31 UTC): the host, three readers in English, Hindi
// and Urdu, and the big screen. All play in step at their true speed, from
// capture second 31.0 at the start of the scene. They stop on the last frame
// before the third line arrives (its translation was written with a dash),
// and hold it. Only the first clip is heard, the one that holds lines 1 and
// 2, so every word that is heard is captioned. The lights of the room behind
// the phones are a drawing and stand for no number of people. Then the
// camera pulls back to the room's big screen on the wall, and the room's
// printed poster comes out of the thread. The room was ended after filming.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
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
const LANG_AT = 15.0;
/** The camera pulls back to the big screen on the wall. */
const BACK_AT = 21.0;
/** The camera moves across to the poster's place. */
const POSTER_AT = 25.5;
/** The room's printed poster comes out of the thread once the big screen has moved out of its way. */
const POSTER_RISE = POSTER_AT + 0.6;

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
/** The voice fed to the host's microphone: the first Mixat clip of scene 4, the one that holds lines 1 and 2. */
export const S7_VOICE_AT = 3.154;
/** The clip ends at 8.154 and is faded out by 8.204; the label stays until it has gone. */
const VOICE_END = 8.6;
/** Lines 1 and 2 arrive on every phone. */
const LINES_AT = [10.78, 12.6];

// The host's phone: [x, y, film px per point].
const HOST_START = [1440, 540, 1.25];
// In the room the four phones stand small among the lights, so the room is seen; then the camera pushes into the three readers.
const ROOM_Y = 700;
const ROOM_PPP = 0.62;
const HOST_MOVES: Move[] = [
  { at: ROOM_AT - 0.1, dur: 1.0, to: [300, ROOM_Y, ROOM_PPP] },
  { at: LANG_AT - 0.1, dur: 1.0, to: [-420, 640, 1.1] },
];
/** The music's bar hits while the room waits for its lines (2:20, 2:22, 2:24). */
const BAR_HITS = [10.0, 12.0, 14.0];
// The three readers, left to right: English, Hindi, Urdu.
const READERS = [
  { name: "English.", dir: "majlis-reader-en", x1: 740, x2: 420, x3: 700, delay: 0.5 },
  { name: "Hindi.", dir: "majlis-reader-hi", x1: 1180, x2: 960, x3: 960, delay: 0.8 },
  { name: "Urdu.", dir: "majlis-reader-ur", x1: 1620, x2: 1500, x3: 1220, delay: 1.1 },
];

// The big screen: the stage page of the same room (captures/motion/f-majlis-stage-en-1080p), cut with
//   python3 scripts/take.py f-majlis-stage-en-1080p.mp4 majlis-stage 2925-2933
// and shown at the frame the phones hold, so it shows lines 1 and 2 as they do.
const STAGE_FRAME = ROOM_LAST;
// The stage page was filmed at 1920 by 1080, so at 960 by 540 it is shown at exactly half size.
const SCR_W = 960;
const SCR_H = 540;
const BEZEL = 14;
/** Height of the screen's centre once the camera has pulled back: it hangs just above the thread. */
const SCR_Y = 334;
// The room's printable poster (captures/poster/f-majlis-poster-a4-200dpi.png, 1653 by 2339).
const POSTER_H = 560;
const POSTER_W = Math.round((POSTER_H * 1653) / 2339);
/** Space between the big screen and the poster once the camera has moved across. */
const GAP = 110;
// Screen and poster side by side, the pair centred: the camera moves left by PAN, the poster's centre is POSTER_X.
const PAIR = SCR_W + 2 * BEZEL + GAP + POSTER_W;
const PAN = 960 - ((W - PAIR) / 2 + SCR_W / 2 + BEZEL);
const POSTER_X = (W + PAIR) / 2 - POSTER_W / 2;
/** Pulled back, the three readers are small phones in front of the wall, between the thread and the labels. */
const READER_BACK = { y: 812, ppp: 0.34 };

// The room: small lights in rows, drawn. Their places are fixed; a wave of light leaves the host and
// crosses them as the room opens and each time a line arrives on every phone.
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

// Threads run out from the speaker's phone: one to each reader as it lands (on its pluck), then a few
// on into the room of lights. A line that arrives runs along the readers' threads; the music's bar hits
// run out along the others. Like the lights, they are a drawing.
const READER_LANDS = [9.0, 9.3, 9.6];
const FAN = [
  [0, 12],
  [1, 17],
  [0, 21],
  [2, 23],
  [1, 27],
  [0, 30],
  [2, 31],
].map(([row, col]) => LIGHTS[row * 34 + col]);
const FAN_AT = 9.6;
const THREADS_OUT = LANG_AT - 0.45;
/** A thread from one point to another, sagging upwards like a line thrown across the room. */
const arc = (sx: number, sy: number, ex: number, ey: number, lift: number) =>
  `M${sx.toFixed(1)} ${sy.toFixed(1)}Q${((sx + ex) / 2).toFixed(1)} ${Math.max(215, Math.min(sy, ey) - lift).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;

export const Scene7: React.FC = () => {
  const t = useT();
  const tf = t + scenes.s7.start;
  const slide = W * (1 - whipK(t, 0));
  const [hx, hy, hppp] = track(t, HOST_START, HOST_MOVES);
  const hostIn = prog(t, 0.15, 1.2, curves.settle);
  const room = prog(t, ROOM_AT, 1.2, curves.standard);
  const lang = prog(t, LANG_AT - 0.1, 1.0, curves.glide);
  // The pull back to the big screen, then the move to the poster.
  const back = prog(t, BACK_AT, 1.5, curves.glide);
  const pan = prog(t, POSTER_AT, 1.1, curves.glide);
  const lightsOn = room * (1 - prog(t, BACK_AT - 0.2, 0.9, curves.standard));
  // On the music's bar hits between the lines, the whole room of lights breathes once, softly.
  const glow = BAR_HITS.reduce((g, b) => (t >= b ? Math.max(g, Math.min(1, (t - b) / 0.06) * Math.exp(-(t - b) / 0.35)) : g), 0);
  // The big screen: centre (SCR_X, SCR_Y) once the camera has pulled back, seen larger and higher before.
  const zoom = lerp(2.0, 1, back);
  const scrX = 960 - PAN * pan;
  const scrY = 1040 + (SCR_Y - 1040) * zoom;
  // Once pulled back, the camera keeps drifting in a little, about the thread, so nothing stands still.
  const drift = 1 + 0.025 * prog(t, BACK_AT + 1.5, LEN - BACK_AT - 1.5, curves.linear);
  const drifted = drift > 1 ? { transform: `scale(${drift})`, transformOrigin: `960px ${S7_THREAD_Y}px` } : {};

  const entry = lerp(S6_END_THREAD_Y, S7_THREAD_Y, prog(t, 0.05, 0.9, curves.settle));
  const yOf = (x: number) => stepY(x, 0, 560, entry, S7_THREAD_Y);
  const energy = ring(t, [[0.3, 6], [2.0, 5], [ROOM_AT, 6], ...BAR_HITS.map((b) => [b, 3] as const), [LANG_AT, 5], [LANG_AT + 1, 3], [LANG_AT + 2, 3], [24.0, 3]], 1.3, 0.8);
  const amp = (x: number) => energy * awayFrom(x, hx - 206 * hppp - 30, hx + 206 * hppp + 30, 200);
  const hostRest = restTurn(t, -1, 2);

  return (
    <AbsoluteFill style={{ transform: slide ? `translateX(${slide}px)` : undefined }}>
      <StageGround />
      {/* The room of lights, a drawing */}
      {lightsOn > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, opacity: lightsOn }}>
          {LIGHTS.map((l, i) => {
            const d = Math.hypot(l.x - 300, l.y - ROOM_Y) / 1700;
            let hit = 0;
            for (const at of [ROOM_AT + 0.2, ...LINES_AT]) {
              const reach = (t - at) * 0.95 - l.phase * 0.06;
              if (reach > -0.3 && reach < 1.6) hit = Math.max(hit, Math.exp(-Math.pow((d - reach) * 5, 2)));
            }
            const o = Math.min(1, 0.34 + 0.2 * glow + 0.66 * hit);
            return <rect key={i} x={l.x - 6 * l.s} y={l.y - 10 * l.s} width={12 * l.s} height={20 * l.s} rx={2.8 * l.s} fill={color.white} opacity={o} />;
          })}
        </svg>
      )}
      <AbsoluteFill style={drifted}>
        {/* The room's big screen on the wall: the live stage page of the same room, at the same frame as the phones. */}
        {back > 0 && (
          <div
            style={{
              position: "absolute",
              left: scrX - (SCR_W / 2 + BEZEL) * zoom,
              top: scrY - (SCR_H / 2 + BEZEL) * zoom,
              width: SCR_W + 2 * BEZEL,
              height: SCR_H + 2 * BEZEL,
              transform: `scale(${zoom})`,
              transformOrigin: "0 0",
              background: "#07070D",
              borderRadius: 16,
              padding: BEZEL,
              boxSizing: "border-box",
              boxShadow: "0 30px 80px rgba(0, 0, 20, 0.35)",
            }}
          >
            <Img src={staticFile(`captures/takes/majlis-stage/f0${STAGE_FRAME}.jpg`)} style={{ width: SCR_W, height: SCR_H, display: "block", borderRadius: 4 }} />
          </div>
        )}
        {/* The room's printed poster, out of the thread as the stall's was. */}
        {pan > 0 && (
          <div style={{ position: "absolute", left: POSTER_X - POSTER_W / 2, top: 0, width: POSTER_W, height: S7_THREAD_Y, overflow: "hidden" }}>
            <Img
              src={staticFile("captures/print/majlis-poster.png")}
              style={{
                position: "absolute",
                left: 0,
                top: S7_THREAD_Y - POSTER_H - 22,
                width: POSTER_W,
                height: POSTER_H,
                transform: `translateY(${(1 - prog(t, POSTER_RISE, 1.1, curves.settle)) * (POSTER_H + 30)}px)`,
                boxShadow: "0 16px 40px rgba(0, 0, 20, 0.3)",
              }}
            />
          </div>
        )}
      </AbsoluteFill>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <ThreadLine d={humLine(-W, W + 8, yOf, tf, amp)} sw={SW} color={color.white} />
      </svg>

      {/* The threads from the speaker's phone, a drawing */}
      {t >= READER_LANDS[0] - 0.2 && t < THREADS_OUT + 0.45 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, opacity: 1 - prog(t, THREADS_OUT, 0.45, curves.standard) }}>
          {READERS.map((r, i) => {
            const come = prog(t, ROOM_AT + r.delay, 1.1, curves.settle);
            const drawn = prog(t, READER_LANDS[i] - 0.15, 0.4, curves.standard);
            if (drawn <= 0) return null;
            const hTop = hy - 433 * hppp * (1 + (0.01 * t) / 8);
            const rx = r.x1 + (1 - come) * 1500;
            const d = arc(hx, hTop, rx, ROOM_Y - 433 * ROOM_PPP, 70 + 0.1 * Math.abs(rx - hx));
            return (
              <g key={i}>
                <path d={d} pathLength={1} fill="none" stroke={color.white} strokeOpacity={0.7} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${drawn} 1`} />
                {LINES_AT.map((at, k) => {
                  const u = prog(t, at - 0.34, 0.34, curves.linear);
                  return u > 0 && u < 1 ? (
                    <path key={k} d={d} pathLength={1} fill="none" stroke={color.white} strokeWidth={5} strokeLinecap="round" strokeDasharray="0.12 1.2" strokeDashoffset={0.12 - u * 1.12} />
                  ) : null;
                })}
              </g>
            );
          })}
          {FAN.map((l, i) => {
            const drawn = prog(t, FAN_AT + i * 0.05, 0.45, curves.standard);
            if (drawn <= 0) return null;
            const d = arc(hx, hy - 433 * hppp * (1 + (0.01 * t) / 8), l.x, l.y, 40 + 0.05 * Math.abs(l.x - hx));
            return (
              <g key={i}>
                <path d={d} pathLength={1} fill="none" stroke={color.white} strokeOpacity={0.36} strokeWidth={2} strokeLinecap="round" strokeDasharray={`${drawn} 1`} />
                {BAR_HITS.map((b, k) => {
                  const u = prog(t, b, 0.6, curves.linear);
                  return u > 0 && u < 1 ? (
                    <path key={k} d={d} pathLength={1} fill="none" stroke={color.white} strokeOpacity={0.75} strokeWidth={3} strokeLinecap="round" strokeDasharray="0.1 1.2" strokeDashoffset={0.1 - u * 1.1} />
                  ) : null;
                })}
              </g>
            );
          })}
        </svg>
      )}

      {/* The host */}
      <Phone x={hx} y={hy + (1 - hostIn) * 1300} ppp={hppp * (1 + 0.01 * t / 8)} turnY={hostRest.turnY} turnX={hostRest.turnX} on="dark">
        <Take dir="majlis-host-en" first={ROOM_FIRST} last={ROOM_LAST} at={ROOM_SHOWN_AT} />
      </Phone>
      {/* The readers */}
      <AbsoluteFill style={drifted}>
        {t >= ROOM_AT &&
          READERS.map((r, i) => {
            // Each phone comes in once the host has moved out of its way, and lands on its pluck (S7 + 9.0, 9.3, 9.6).
            const come = prog(t, ROOM_AT + r.delay, 1.1, curves.settle);
            if (come <= 0) return null;
            const rest = restTurn(t, i % 2 === 0 ? 1 : -1, 3 + i);
            // After the spread the three phones keep coming closer, slowly, until the camera pulls back.
            const near = 0.04 * clamp01((Math.min(t, BACK_AT) - LANG_AT - 1) / 10);
            // Pulled back, they are three phones held up in front of the big screen.
            const x = lerp(lerp(r.x1, r.x2, lang), r.x3, back) - PAN * pan;
            return (
              <Phone
                key={i}
                x={x + (1 - come) * 1500}
                y={lerp(lerp(ROOM_Y, 770, lang), READER_BACK.y, back)}
                ppp={lerp(lerp(ROOM_PPP, 1.3, lang) + near, READER_BACK.ppp, back)}
                turnY={rest.turnY}
                turnX={rest.turnX}
                on="dark"
              >
                <Take dir={r.dir} first={ROOM_FIRST} last={ROOM_LAST} at={ROOM_SHOWN_AT} />
              </Phone>
            );
          })}
      </AbsoluteFill>

      <div style={{ position: "absolute", left: 120, top: 380 }}>
        <Headline at={0.5} out={ROOM_AT - 0.6} size={150} color={color.white} accent={color.cyan} lines={[["One", { w: "voice.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 120, top: 84 }}>
        <Headline at={ROOM_AT + 0.6} out={LANG_AT - 0.6} size={92} color={color.white} accent={color.cyan} lines={[["A", "whole", "room", { w: "reads", accent: true }, { w: "along.", accent: true }]]} />
      </div>
      {READERS.map((r, i) => (
        <Enter key={i} at={LANG_AT + 0.5 + i} out={BACK_AT - 0.45} dist={30} style={{ position: "absolute", left: r.x2 - 300, width: 600, top: 44, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 96, fontWeight: 600, letterSpacing: "-0.02em", color: i === 0 ? color.white : color.white, lineHeight: 1 }}>{r.name}</div>
        </Enter>
      ))}
      <Label at={1.0} out={BACK_AT + 0.3} style={{ position: "absolute", left: 106, bottom: 52, ...BACKING }}>
        Live app: one real Majlis room, a host and three phone windows
      </Label>
      {/* One label for the big screen and the poster, so that it stays long enough to be read twice. */}
      <Label at={BACK_AT + 0.9} out={LEN - 0.9} style={{ position: "absolute", left: 106, bottom: 52, ...BACKING }}>
        Live app: the room&apos;s big screen and its poster
      </Label>
      <Label at={S7_VOICE_AT} out={VOICE_END} style={{ position: "absolute", left: 106, bottom: 104, ...BACKING }}>
        Real Emirati speech, from the Mixat dataset
      </Label>
      <Label at={ROOM_AT + 0.2} out={BACK_AT + 0.3} style={{ position: "absolute", right: 106, bottom: 52, textAlign: "right", ...BACKING }}>
        The room of lights is a drawing.
      </Label>
      <Label at={BACK_AT + 0.9} out={LEN - 0.9} style={{ position: "absolute", right: 106, bottom: 52, textAlign: "right", ...BACKING }}>
        The room was ended after filming. Its code no longer works.
      </Label>
    </AbsoluteFill>
  );
};
