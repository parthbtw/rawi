// Scene 5, 1:16 to 1:38. Heritage words. A dark ground; the phone shows one
// unbroken take of the live app, from its first frame to its last: Home, the
// app's own example story (a computer voice, as the app says itself), the
// heritage word that lights up, its sheet and the Word passport. The thread
// is the line under the heritage word: it turns green only while the app
// lights the word. Then two short real takes, each labelled: the passport
// later, with more words in it, and the phrase of the day added on Home.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, track, useT, whipK } from "../kit/core";
import { Grain } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, phoneLeft, restTurn } from "../kit/Phone";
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

// Two more real takes, cut in on the beat, each shown at its true speed.
//   python3 scripts/take.py e-passport-more-words-en-2x.mp4 s5-more 150-340
//   python3 scripts/take.py e-home-phrase-add-en-2x.mp4 s5-phrase 420-640
/** The passport later, with more words: frame 173 is the first frame of the passport page; its stamps press in to frame 213. */
const MORE_AT = 17.5;
const MORE_FIRST = 173;
/** The phrase of the day on Home: Add to my passport is tapped at frame 486 (8.078 s), and it is added at frame 492. */
const PHRASE_AT = 20.0;
const PHRASE_FIRST = 450;
const PHRASE_TAP = PHRASE_AT + (486 - PHRASE_FIRST) / 60;
/** A cut inside the phone is a short dissolve, so no picture of the app is changed. */
const XFADE = 0.16;

// Heights on the screen, in its own points.
const UNDERLINE = 498.8; // the line under the heritage word in the first caption
const STAMP = 449; // the middle of the stamp in the passport
const MORE_STAMPS = 470; // the middle of the new stamps in the fuller passport
const PHRASE_ROW = 630; // the phrase of the day and its Add to my passport line on Home

// The phone: [x, y, film px per point, the point of the screen held at (x, y)].
// It starts wide, with the line under the heritage word already on the thread
// and the passport count in the top bar in the frame, so the count turning to
// 1 (take 5.72 s) and the word flying into it (6.07 to 6.7 s) are both seen.
const START = [PX, S5_THREAD_Y, 1.33, UNDERLINE];
/** The word has flown into the passport count. */
const FLOWN = tk(6.75);
/** The word lands in the count (capture 6.823 s): the thread gives a small pluck with the landing sound. */
const LANDED = tk(6.823);
const MOVES: Move[] = [
  { at: 0.3, dur: FLOWN - 0.3, to: [PX, S5_THREAD_Y, 1.36, UNDERLINE], ease: curves.linear },
  // The word is in the passport: in on the first caption, its line still on the thread.
  { at: FLOWN, dur: 0.85, to: [PX - 30, S5_THREAD_Y, 2.36, UNDERLINE], ease: curves.fly },
  { at: FLOWN + 0.85, dur: WORD_TAP + 0.15 - (FLOWN + 0.85), to: [PX - 30, S5_THREAD_Y, 2.42, UNDERLINE], ease: curves.linear },
  // The word is tapped: back for its sheet, then down the sheet as one reads it.
  { at: WORD_TAP + 0.15, dur: 1.0, to: [PX, 540, 2.0, 345] },
  { at: WORD_TAP + 1.15, dur: SHEET_DOWN - 0.15 - (WORD_TAP + 1.15), to: [PX, 540, 2.0, 520], ease: curves.breathe },
  // The sheet goes down: up to the passport count, which is tapped next.
  { at: SHEET_DOWN + 0.05, dur: 1.2, to: [PX, 540, 1.76, 336.8] },
  // The passport opens: the stamp comes to rest on the thread.
  { at: PASSPORT_AT, dur: 0.9, to: [PX, S5_THREAD_Y, 1.76, STAMP] },
  { at: PASSPORT_AT + 0.9, dur: MORE_AT - PASSPORT_AT - 0.9, to: [PX, S5_THREAD_Y, 1.79, STAMP], ease: curves.linear },
  // Later, with more words: the new stamps come to rest on the thread.
  { at: MORE_AT, dur: 0.7, to: [PX, S5_THREAD_Y, 1.72, MORE_STAMPS] },
  { at: MORE_AT + 0.7, dur: PHRASE_AT - MORE_AT - 0.7, to: [PX, S5_THREAD_Y, 1.77, MORE_STAMPS], ease: curves.linear },
  // The phrase of the day on Home.
  { at: PHRASE_AT, dur: 0.7, to: [PX, S5_THREAD_Y, 1.84, PHRASE_ROW] },
  { at: PHRASE_AT + 0.7, dur: 2.0, to: [PX, S5_THREAD_Y, 1.9, PHRASE_ROW], ease: curves.linear },
];

/** The screen: the first take, then the two later ones, each cut in with a short dissolve. */
const Screens: React.FC = () => {
  const t = useT();
  const toMore = prog(t, MORE_AT, XFADE, curves.linear);
  const toPhrase = prog(t, PHRASE_AT, XFADE, curves.linear);
  const layer = (opacity: number, child: React.ReactNode) => (
    <div style={{ position: "absolute", left: 0, top: 0, width: SCREEN_W, height: SCREEN_H, opacity }}>{child}</div>
  );
  return (
    <div style={{ position: "relative", width: SCREEN_W, height: SCREEN_H }}>
      {toMore < 1 && layer(1, <Take dir="heritage-joined" frames={TAKE_FRAMES} at={TAKE_AT} />)}
      {toMore > 0 && toPhrase < 1 && layer(toMore, <Take dir="s5-more" first={MORE_FIRST} last={340} at={MORE_AT} />)}
      {toPhrase > 0 && layer(toPhrase, <Take dir="s5-phrase" first={PHRASE_FIRST} last={640} at={PHRASE_AT} />)}
    </div>
  );
};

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
  const energy = ring(t, [[0.3, 6], [LIT_AT, 7], [LANDED, 3], [SHEET_UP, 3], [PASSPORT_AT, 3], [STAMP_AT, 4], [MORE_AT, 4], [PHRASE_AT, 3], [PHRASE_TAP + 0.1, 4]], 1.2, 0.7);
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
        <Screens />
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
      {/* One label for both short takes, so it can be read: they last 4.5 s together. */}
      <Label at={MORE_AT + 0.1} out={22.2} style={{ position: "absolute", left: 120, bottom: 84 }}>
        Live app, later: more words collected.
      </Label>
    </AbsoluteFill>
  );
};
