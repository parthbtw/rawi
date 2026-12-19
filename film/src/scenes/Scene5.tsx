// Scene 5, 1:16 to 1:38. Heritage words. A dark ground; the phone shows the
// app's own example story (a computer voice, as the app says itself), the
// page of the word and the Word passport. The thread is the line under the
// heritage word: it turns green only while the app lights the word.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, Move, W, clamp01, curves, lerp, prog, track, useT, whipK } from "../kit/core";
import { Grain } from "../kit/Ground";
import { Phone, phoneLeft, restTurn } from "../kit/Phone";
import { Shot, shotAt } from "../kit/Take";
import { ThreadLine, awayFrom, humLine, ring, stepY } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color, gradient } from "../kit/tokens";
import { scenes } from "../timeline";
import { S4_END_THREAD_Y } from "./Scene4";

export const S5_THREAD_Y = 640;
const SW = 9;
const PX = 1440;

/** The story starts to play here, so that the app lights the word on the beat. */
export const S5_VOICE_AT = 1.93;
const LIT_AT = S5_VOICE_AT + 0.57;
const LIT_END = S5_VOICE_AT + 2.45;
const SHEET_AT = 5.0;
const PAGE_AT = 6.5;
const PASSPORT_AT = 13.0;

// Stills of the live app, in the order the app shows them (audio time of each is in the capture manifest).
const story = "en/story-heritage-2-";
const SHOTS: ReadonlyArray<readonly [number, string]> = [
  [-9, `${story}start.png`],
  [S5_VOICE_AT + 0.0, `${story}playing-00.png`],
  [S5_VOICE_AT + 0.06, `${story}playing-01.png`],
  [S5_VOICE_AT + 0.23, `${story}playing-02.png`],
  [S5_VOICE_AT + 0.57, `${story}playing-03.png`],
  [S5_VOICE_AT + 0.85, `${story}playing-04.png`],
  [S5_VOICE_AT + 1.14, `${story}playing-05.png`],
  [S5_VOICE_AT + 1.45, `${story}playing-06.png`],
  [S5_VOICE_AT + 1.75, `${story}playing-07.png`],
  [S5_VOICE_AT + 2.06, `${story}playing-08.png`],
  [SHEET_AT, "en/story-word-sheet-bisht.png"],
  [PAGE_AT, "en/word-bisht.png"],
  [PASSPORT_AT, "en/passport-3-words.png"],
];

// The camera: [phone x, phone y, film px per point, the point of the screen held at (x, y)].
const START = [PX, 540, 1.4, 440];
const MOVES: Move[] = [
  // In on the first caption as the story starts: the underline of the word lands on the thread.
  { at: S5_VOICE_AT - 0.03, dur: 0.6, to: [PX, 540, 2.4, 485], ease: curves.fly },
  { at: LIT_AT, dur: SHEET_AT - LIT_AT, to: [PX, 540, 2.48, 486], ease: curves.linear },
  // The word is tapped: its sheet, then its page.
  { at: SHEET_AT, dur: 0.9, to: [PX, 540, 2.0, 370] },
  { at: PAGE_AT, dur: 0.001, to: [PX, 540, 2.0, 353] },
  { at: PAGE_AT, dur: PASSPORT_AT - PAGE_AT, to: [PX, 540, 2.07, 356], ease: curves.linear },
  // The passport.
  { at: PASSPORT_AT, dur: 0.9, to: [PX, 540, 1.9, 330] },
  { at: PASSPORT_AT + 0.9, dur: 8.1, to: [PX, 540, 1.97, 333], ease: curves.linear },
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
  const energy = ring(t, [[0.3, 6], [LIT_AT, 7], [SHEET_AT, 3], [PAGE_AT, 3], [PASSPORT_AT, 4]], 1.2, 0.7);
  const amp = (x: number) => energy * awayFrom(x, left - 30, right + 30, 240);
  const lit = prog(t, LIT_AT, 0.45, curves.standard) * (1 - prog(t, LIT_END, 0.6, curves.standard));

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
            drawn={prog(t, LIT_AT, 0.5, curves.standard)}
            opacity={clamp01(lit * 1.4)}
          />
        )}
      </svg>
      <Phone x={cx} y={cy} ay={ay} ppp={ppp} on="dark" {...restTurn(t, 1, 1)}>
        <Shot src={shotAt(t, SHOTS)} />
      </Phone>

      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={0.5}
          out={SHEET_AT + 0.6}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["Some", "words", "carry"], ["a", "whole", { w: "place.", accent: true }]]}
        />
      </div>
      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={PAGE_AT}
          out={PASSPORT_AT - 0.4}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["138", "heritage", "words,"], [{ w: "explained.", accent: true }]]}
        />
      </div>
      <div style={{ position: "absolute", left: 120, top: 372 }}>
        <Headline
          at={PASSPORT_AT + 0.5}
          out={20.6}
          size={92}
          color={color.white}
          accent={color.cyan}
          lines={[["Collect", "the", "ones"], ["you", { w: "hear.", accent: true }]]}
        />
      </div>
      <Label at={S5_VOICE_AT} out={SHEET_AT + 0.6} style={{ position: "absolute", left: 120, bottom: 84 }}>
        Computer voice. An example story in the app.
      </Label>
    </AbsoluteFill>
  );
};
