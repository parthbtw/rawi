// Scene 4, 0:36 to 1:16. Listen, the heart of the film. Calm pale ground, the
// phone with the real app, and the thread running through the app's own mark.
// The screen is one unbroken real time take of the live app with the real
// speech model, shown frame for frame from its first frame to the end of the
// scene: the phone never leaves. The voice heard is the same file that was
// played into the app's microphone, started at the same instant.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, track, useT, whipK } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { Phone, SCREEN_H, phoneLeft, restTurn } from "../kit/Phone";
import { Take } from "../kit/Take";
import { ThreadLine, awayFrom, humPath } from "../kit/Thread";
import { Enter, Headline } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { scenes } from "../timeline";
import take from "../data/take-listen.json";
import env565 from "../data/env-mixat-test-00565.json";
import env564 from "../data/env-mixat-test-00564.json";

const LEN = scenes.s4.end - scenes.s4.start;
// The phone at rest in the first shot: whole, a little larger than the frame is tall.
const PPP = 1.25;
const PHONE_X = 1490;
const PHONE_Y = 548;
// The app's own mark: 244.8 points under the top of the screen on Welcome,
// 199.6 on Listen. Its stroke is 148 / 18 points wide.
const MARK_Y_WELCOME = 244.8;
const MARK_Y_LISTEN = 199.6;
export const S4_THREAD_Y = Math.round(PHONE_Y + (MARK_Y_WELCOME - SCREEN_H / 2) * PPP);
export const S4_THREAD_SW = Math.round((148 / 18) * PPP * 10) / 10;

/** Second of the scene at which the take's first frame is shown, placed so that Listen opens on a bar line. */
export const S4_TAKE_AT = take.at + 2;
/** Second of the scene at which the file played into the microphone starts. The film plays the same file from here. */
export const S4_MIC_AT = S4_TAKE_AT + take.mic;
const CLIP1_AT = S4_TAKE_AT + take.clip1;
const CLIP2_AT = S4_TAKE_AT + take.clip2;
const OPEN_AT = S4_TAKE_AT + take.open;
const LINE1_AT = S4_TAKE_AT + take.lines[0];
/** "And you understand." lands with the third line's English, the one that came with the usual wait (0:58.8). */
const UNDERSTAND_AT = S4_TAKE_AT + take.english[2] - 0.26;
/** The two facts, each on a bar line, after the last line has been read. */
const FACT1_AT = 28.0;
const FACT2_AT = 34.0;

// The camera: [phone x, film px per point, height of the app's mark in the frame, where that mark is on the screen in points].
// The phone hangs from its own mark, and the thread runs through that mark, so the thread stays level while the camera moves.
const PIN = 118;
const END_PIN = 259;
const START = [PHONE_X, PPP, S4_THREAD_Y, MARK_Y_WELCOME];
const MOVES: Move[] = [
  // While Welcome waits for the tap, the camera creeps in on the mark, so the picture never stands still.
  { at: 1.6, dur: OPEN_AT - 1.6, to: [PHONE_X, PPP * 1.045, S4_THREAD_Y, MARK_Y_WELCOME], ease: curves.linear },
  // Closer as Listen opens: the mark and the place where the captions will be.
  { at: OPEN_AT, dur: 1.4, to: [1400, 1.6, PIN, MARK_Y_LISTEN] },
  { at: OPEN_AT + 1.4, dur: LINE1_AT - 0.35 - OPEN_AT - 1.4, to: [1400, 1.64, PIN, MARK_Y_LISTEN], ease: curves.linear },
  // Closer again as the first line is written, and slowly on while the lines add up.
  { at: LINE1_AT - 0.35, dur: 1.4, to: [1380, 1.8, PIN, MARK_Y_LISTEN] },
  { at: LINE1_AT + 1.05, dur: FACT1_AT - 1.4 - LINE1_AT - 1.05, to: [1380, 1.85, PIN, MARK_Y_LISTEN], ease: curves.linear },
  // The whole phone again for the two facts. It stays to the end.
  { at: FACT1_AT - 1.4, dur: 1.4, to: [1500, 1.3, END_PIN, MARK_Y_LISTEN] },
  { at: FACT1_AT, dur: LEN - FACT1_AT + 0.4, to: [1500, 1.36, END_PIN, MARK_Y_LISTEN], ease: curves.linear },
];
/** Height of the thread as the camera leaves the scene. */
export const S4_END_THREAD_Y = END_PIN;

type Env = { rate: number; seconds: number; angle: number[] };
const envelopeLevel = (env: Env, clipTime: number) => {
  if (clipTime < 0 || clipTime >= env.seconds) return 0;
  const i = Math.floor(clipTime * env.rate);
  return i < env.angle.length ? env.angle[i] / 45 : 0;
};
/** Loudness 0 to 1 of the voice in the microphone, from the same two clips. */
const cut = (env: Env, clipTime: number, len: number) => (clipTime < len ? envelopeLevel(env, clipTime) : 0);
const level = (t: number) => Math.max(cut(env565, t - CLIP1_AT, take.clip1Len), cut(env564, t - CLIP2_AT, take.clip2Len));

const Fact: React.FC<{ at: number; out: number; lines: [string, string]; size?: number }> = ({ at, out, lines, size = 74 }) => (
  <div style={{ position: "absolute", left: 128, top: 438 }}>
    <Headline
      at={at}
      out={out}
      size={size}
      color={color.black}
      accent={color.blue}
      gap={0.09}
      lineHeight={1.14}
      lines={lines.map((l, i) => l.split(" ").map((w) => (i === 1 ? { w, accent: true } : w)))}
    />
  </div>
);

export const Scene4: React.FC = () => {
  const t = useT();
  // The ground arrives in a soft dissolve while scene 3 tilts up into its pale top.
  const arrive = prog(t, -0.45, 0.6, curves.linear);
  const phoneIn = prog(t, 0.2, 1.3, curves.settle);
  const [cx, ppp, pin, markPt] = track(t, START, MOVES);
  const py = lerp(H + 1100, pin, phoneIn);
  // At rest the phone keeps a few degrees of turn, which drift slowly.
  const rest = restTurn(t, 1);
  const turnY = lerp(-38, rest.turnY, prog(t, 0.2, 2.6, curves.settle));
  const turnX = lerp(16, rest.turnX, prog(t, 0.2, 2.2, curves.settle));
  // The camera whips away along the thread into scene 5.
  const slide = -W * whipK(t, LEN);

  // The thread runs through the app's own mark, behind the phone.
  const sw = (148 / 18) * ppp;
  const left = phoneLeft(cx, ppp);
  const right = cx + (cx - left);
  // It hums with the voice, and is still where it meets the phone.
  const voice = level(t);
  const energy = 1.2 * clamp01((t - 1.5) / 1.5) + 9 * voice;
  const amp = (x: number) => energy * awayFrom(x, left - 40, right + 40, 260);

  return (
    <AbsoluteFill style={{ opacity: arrive, transform: slide ? `translateX(${slide}px)` : undefined }}>
      <SkyGround poolX={cx} poolY={500} level={voice} />
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <ThreadLine d={humPath(-8, W * 2, pin, t + scenes.s4.start, amp)} sw={sw} color={color.black} />
      </svg>
      <Phone x={cx} y={py} ay={markPt} ppp={ppp} turnY={turnY} turnX={turnX} on="light">
        <Take dir={take.dir} frames={take.frames} at={S4_TAKE_AT} />
      </Phone>

      <div style={{ position: "absolute", left: 128, top: 446 }}>
        <Headline at={4.0} out={CLIP1_AT + 2.4} size={116} color={color.black} accent={color.blue} lines={[["Someone", "speaks"], [{ w: "Emirati.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 128, top: 446 }}>
        <Headline at={12.0} out={UNDERSTAND_AT - 0.55} size={116} color={color.black} accent={color.blue} lines={[["Rawi", "writes"], ["it", { w: "down.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 128, top: 446 }}>
        <Headline at={UNDERSTAND_AT} out={FACT1_AT - 1.6} size={108} color={color.black} accent={color.blue} lines={[["And", "you"], [{ w: "understand.", accent: true }]]} />
      </div>
      <Fact at={FACT1_AT} out={FACT2_AT - 0.6} lines={["Our own speech model,", "fine-tuned on Emirati Arabic."]} />
      <Fact at={FACT2_AT} out={LEN - 0.55} size={96} lines={["On any phone.", "Nothing to install."]} />

      {/* What is real here, as one block */}
      <Enter at={S4_TAKE_AT} out={LEN - 0.5} dist={14} blur={4} style={{ position: "absolute", left: 128, bottom: 70 }}>
        <div style={{ fontFamily: font.latin, fontSize: 30, fontWeight: 500, lineHeight: 1.36, color: "rgba(0,0,12,0.8)", whiteSpace: "nowrap" }}>
          <div style={{ fontWeight: 600, color: color.black }}>Live app, one take, not sped up</div>
          <div>Real Emirati speech, from the Mixat dataset</div>
          <div>Chosen clips, not typical accuracy.</div>
        </div>
      </Enter>
    </AbsoluteFill>
  );
};
