// Scene 5, 1:16 to 1:38. Heritage words. A dark ground; the phone shows one
// unbroken take of the live app, from its first frame to its last: Home, the
// app's own example story (a computer voice, as the app says itself), the
// heritage word that lights up, its sheet and the Word passport. The thread
// is the line under the heritage word: it turns green only while the app
// lights the word.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, track, useT, whipK } from "../kit/core";
import { Grain } from "../kit/Ground";
import { Phone, phoneLeft, restTurn } from "../kit/Phone";
import { Take } from "../kit/Take";
import { ThreadLine, awayFrom, humLine, ring, stepY } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color, gradient } from "../kit/tokens";
import { scenes } from "../timeline";
import { S4_END_THREAD_Y } from "./Scene4";

export const S5_THREAD_Y = 640;
const SW = 9;
const PX = 1440;

// The take (captures/motion/e-story-sheet-to-passport-en-2x, 21.9 s). Its
// first frame is shown TAKE_AT seconds into the scene and it plays at its
// true speed to the end, so the app lights the word on the bar line at 1:22.
const TAKE_FRAMES = 1314;
const TAKE_AT = -0.07;
/** A second of the take, in seconds of the scene. */
const tk = (s: number) => s + TAKE_AT;

const PLAY_TAP = tk(5.281);
/** The story's sound starts here. */
export const S5_VOICE_AT = tk(5.405);
/** The app lights the word and sends it to the passport count. */
const LIT_AT = tk(6.07);
const LIT_END = tk(6.95);
const WORD_TAP = tk(9.105);
const SHEET_UP = tk(9.4);
const SHEET_DOWN = tk(14.314);
const COUNT_TAP = tk(15.865);
const PASSPORT_AT = tk(16.004);
/** The stamp has pressed in. */
const STAMP_AT = tk(16.47);

// Heights on the screen, in its own points.
const UNDERLINE = 498.8; // the line under the heritage word in the first caption
const STAMP = 449; // the middle of the stamp in the passport

// The phone: [x, y, film px per point, the point of the screen held at (x, y)].
const START = [PX, 610, 1.4, UNDERLINE];
const MOVES: Move[] = [
  { at: 0.3, dur: 5.0, to: [PX, 610, 1.46, UNDERLINE], ease: curves.linear },
  // Play is tapped: in on the first caption, so the line under the word lands on the thread.
  { at: PLAY_TAP + 0.1, dur: 0.66, to: [PX - 30, S5_THREAD_Y, 2.36, UNDERLINE], ease: curves.fly },
  { at: PLAY_TAP + 0.76, dur: WORD_TAP + 0.15 - (PLAY_TAP + 0.76), to: [PX - 30, S5_THREAD_Y, 2.42, UNDERLINE], ease: curves.linear },
  // The word is tapped: back for its sheet, then down the sheet as one reads it.
  { at: WORD_TAP + 0.15, dur: 1.0, to: [PX, 540, 2.0, 345] },
  { at: WORD_TAP + 1.15, dur: SHEET_DOWN - 0.15 - (WORD_TAP + 1.15), to: [PX, 540, 2.0, 520], ease: curves.breathe },
  // The sheet goes down: up to the passport count, which is tapped next.
  { at: SHEET_DOWN + 0.05, dur: 1.2, to: [PX, 540, 1.76, 336.8] },
  // The passport opens: the stamp comes to rest on the thread.
  { at: PASSPORT_AT, dur: 0.9, to: [PX, S5_THREAD_Y, 1.76, STAMP] },
  { at: PASSPORT_AT + 0.9, dur: 1.75, to: [PX, S5_THREAD_Y, 1.79, STAMP], ease: curves.linear },
  // Down the list of what is still to find.
  { at: PASSPORT_AT + 2.65, dur: 2.7, to: [PX, S5_THREAD_Y, 1.82, 552], ease: curves.breathe },
];

export const Scene5: React.FC = () => {
  const t = useT();
  const tf = t + scenes.s5.start;
  // The camera whips in along the thread from scene 4.
  const slide = W * (1 - whipK(t, 0));
  const [cx, cy, ppp, ay] = track(t, START, MOVES);
  const left = phoneLeft(cx, ppp);
  const right = cx + (cx - left);

  // The thread comes in at the height it had in scene 4 and swings level.
  const entry = lerp(S4_END_THREAD_Y, S5_THREAD_Y, prog(t, 0.05, 0.9, curves.settle));
  const yOf = (x: number) => stepY(x, 0, 560, entry, S5_THREAD_Y);
  const energy = ring(t, [[0.3, 6], [LIT_AT, 7], [SHEET_UP, 3], [PASSPORT_AT, 3], [STAMP_AT, 4]], 1.2, 0.7);
  const amp = (x: number) => energy * awayFrom(x, left - 30, right + 30, 240);
  const lit = prog(t, LIT_AT, 0.3, curves.standard) * (1 - prog(t, LIT_END, 0.7, curves.standard));

  return (
    <AbsoluteFill style={{ transform: slide ? `translateX(${slide}px)` : undefined }}>
      <AbsoluteFill style={{ backgroundImage: gradient.miniCard }}>
        <Grain kind="dark" />
      </AbsoluteFill>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <ThreadLine d={humLine(-W, W + 8, yOf, tf, amp)} sw={SW} color={color.white} />
        {lit > 0 && (
          <ThreadLine
            d={humLine(left + 6, -8, yOf, tf, amp)}
            sw={SW}
            color={color.heritageGlow}
            drawn={prog(t, LIT_AT, 0.45, curves.standard)}
            opacity={clamp01(lit * 1.4)}
          />
        )}
      </svg>
      <Phone x={cx} y={cy} ay={ay} ppp={ppp} on="dark" {...restTurn(t, 1, 1)}>
        <Take dir="heritage-joined" frames={TAKE_FRAMES} at={TAKE_AT} />
      </Phone>

      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={0.5}
          out={WORD_TAP - 0.1}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["Some", "words", "carry"], ["a", "whole", { w: "place.", accent: true }]]}
        />
      </div>
      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={SHEET_UP + 0.2}
          out={SHEET_DOWN + 0.2}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["138", "heritage", "words,"], [{ w: "explained.", accent: true }]]}
        />
      </div>
      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={PASSPORT_AT + 0.5}
          out={20.9}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["Collect", "the", "ones"], ["you", { w: "hear.", accent: true }]]}
        />
      </div>
      <Label at={2.9} out={WORD_TAP + 0.4} style={{ position: "absolute", left: 120, bottom: 84 }}>
        Computer voice. An example story in the app.
      </Label>
    </AbsoluteFill>
  );
};
