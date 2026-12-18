// Scene 2, 0:08 to 0:26. The problem: one real word, one wrong letter, then
// the number. Black ground. The Arabic comes from the Mixat transcript and
// from the saved captions in apps/web/lib/study/captions.json.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, arrive, clamp01, curves, lerp, mix, prog, rand, useT } from "../kit/core";
import { BlackGround } from "../kit/Ground";
import { Stitch, ThreadLine, awayFrom, humPath, ring } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { envelopeAngle } from "../kit/voice";
import { S1_END_SW, S1_END_Y, S1_HUM } from "./Scene1";
import { scenes } from "../timeline";
import env994 from "../data/env-mixat-test-00994.json";

// The word as the people who made Mixat wrote it, and as OpenAI's model wrote it.
const HUMAN = "\u0635\u064a\u0627\u062d";
const OPENAI = "\u0635\u064a\u0627\u0639";
// Share of each word's width taken by its last letter (measured in Readex Pro 400).
const LAST_HUMAN = 70.9 / 238.8;
const LAST_OPENAI = 59.0 / 226.9;

export const S2_THREAD_Y = 738;
export const S2_THREAD_SW = 10;

/** Second (in the scene) at which the first word of the clip is heard again. */
export const S2_WORD_REPLAY = 2.0;
/** The stretch of clip 00994 that holds the first word. */
export const WORD_IN_CLIP = { from: 0.2, to: 1.0 };

// ---------------------------------------------------------------------------
// A thousand words as a thousand short pieces of thread. 177 of them are
// wrong: 17.7 percent, the word error rate of OpenAI's model on the Mixat
// test set (docs/benchmark.md). Which pieces are marked is a drawing, the
// share is the number.
// ---------------------------------------------------------------------------
const N = 1000;
const COLS = 25;
const PITCH_X = 31;
const PITCH_Y = 17;
const DASH_W = 20;
const DASH_H = 4;
const GRID_X = 1058;
const GRID_Y = 206;

const order = Array.from({ length: N }, (_, i) => i)
  .map((i) => ({ i, k: rand(i * 3 + 7) }))
  .sort((a, b) => a.k - b.k)
  .map((o) => o.i);
/** rank[i] is the place of piece i in the order in which pieces turn wrong. */
const rank: number[] = [];
order.forEach((i, r) => (rank[i] = r));

type DashesProps = {
  /** 0: along the old thread. 1: in the grid. */
  toGrid: number;
  /** 0: in the grid. 1: gathered into one thread. */
  toThread: number;
  /** How many pieces are marked wrong. */
  wrong: number;
  fromY: number;
  fromSw: number;
  toY: number;
  toSw: number;
  /** Seconds, for the slow band of light that runs over the held pieces. */
  time?: number;
};

export const Dashes: React.FC<DashesProps> = ({ toGrid, toThread, wrong, fromY, fromSw, toY, toSw, time = 0 }) => {
  const seg = W / N;
  const pieces = [];
  for (let i = 0; i < N; i++) {
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    const gx = GRID_X + c * PITCH_X;
    const gy = GRID_Y + r * PITCH_Y;
    const isWrong = rank[i] < wrong;
    // Each piece leaves a little after its neighbour, so the move runs like a wave.
    const d1 = (i / N) * 0.55 + rand(i + 11) * 0.08;
    const a = curves.fly(clamp01((toGrid - d1) / (1 - 0.63)));
    // Gathering: the top rows leave first. Each piece first rises to the height
    // of the new thread, then runs along it to its place, like a bead on a string.
    const d2 = (i / N) * 0.52 + rand(i + 29) * 0.06;
    const u = clamp01((toThread - d2) / (1 - 0.58));
    const b = curves.fly(u);
    const up = curves.standard(clamp01(u * 1.9));
    // Along the old thread, in the grid, along the new thread.
    const x0 = i * seg;
    const x2 = i * seg;
    let x = lerp(x0, gx, a);
    let y = lerp(fromY - fromSw / 2, gy + (isWrong ? 5 : 0), a);
    let w = lerp(seg + 0.6, DASH_W, a);
    let h = lerp(fromSw, DASH_H, a);
    if (u > 0) {
      x = lerp(x, x2, b);
      y = lerp(y, toY - toSw / 2, up);
      w = lerp(w, seg + 0.6, b);
      h = lerp(h, toSw, up);
    }
    const fill = isWrong ? mix(color.dangerOnDark, color.white, b) : color.white;
    // Light runs slowly over the cloth of pieces, corner to corner.
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (time * 0.6 - c * 0.034 - r * 0.021));
    const held = isWrong ? 1 : 0.62 + 0.38 * wave;
    pieces.push(<rect key={i} x={x} y={y} width={w} height={h} fill={fill} opacity={lerp(lerp(1, held, a), 1, b)} />);
  }
  return <>{pieces}</>;
};

const TwoTone: React.FC<{ word: string; share: number; tone: string; k: number; size: number }> = ({ word, share, tone, k, size }) => {
  // One text node, so the letters stay joined. The last letter is at the left
  // end of the word; a hard-edged gradient colours only that part.
  const edge = `${(share * 100).toFixed(2)}%`;
  const last = mix(color.white, tone, k);
  return (
    <span
      dir="rtl"
      lang="ar"
      style={{
        fontFamily: font.arabic,
        fontSize: size,
        fontWeight: 400,
        lineHeight: 1.25,
        backgroundImage: `linear-gradient(90deg, ${last} 0, ${last} ${edge}, ${color.white} ${edge}, ${color.white} 100%)`,
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        color: "transparent",
        display: "inline-block",
        whiteSpace: "nowrap",
      }}
    >
      {word}
    </span>
  );
};

const Rise: React.FC<{ at: number; out?: number; dist?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({
  at,
  out,
  dist = 36,
  children,
  style,
}) => {
  const t = useT();
  const a = arrive(t, at, 0.8);
  const leave = out === undefined ? 0 : prog(t, out, 0.45, curves.leave);
  return (
    <div
      style={{
        opacity: a.o * (1 - leave),
        transform: `translateY(${Math.round(a.move * dist - leave * 24)}px)`,
        filter: !a.done || leave > 0 ? `blur(${a.soft * 10 + leave * 8}px)` : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const Scene2: React.FC = () => {
  const t = useT();
  const LEFT = 560;
  const RIGHT = 1360;
  const wordsOut = 11.45;

  // The thread arrives from scene 1 thick and high, and settles as an underline.
  const settle = prog(t, 0, 1.1, curves.glide);
  const y = lerp(S1_END_Y, S2_THREAD_Y, settle);
  const sw = lerp(S1_END_SW, S2_THREAD_SW, settle);
  // The diamond follows the voice: the end of the clip's first phrase, then the one word again.
  const cx = lerp(W / 2, LEFT, prog(t, 1.2, 0.8, curves.glide));
  const voice1 = envelopeAngle(env994, t + 6.0, 0, 4.55); // scene 1's voice still fading
  const voice2 = envelopeAngle(env994, t - S2_WORD_REPLAY + WORD_IN_CLIP.from, WORD_IN_CLIP.from, WORD_IN_CLIP.to);
  const angle = Math.max(voice1, voice2);

  // "One letter.": the thread breaks under the wrong letter.
  // It closes again when the example leaves, so that one whole thread becomes the pieces.
  const split = prog(t, 6.0, 0.5, curves.standard) * (1 - prog(t, 11.0, 0.5, curves.standard));
  // The thread hums, and rings for a moment when something lands on it.
  const energy =
    ring(t, [[2.0, 5], [4.0, 4], [6.0, 9], [8.0, 3]], S1_HUM) * (1 - prog(t, 11.1, 0.5, curves.standard));
  // The waves keep their place across the join with scene 1.
  const tf = t + scenes.s2.start;
  const markL = cx - 9 * sw;
  const markR = cx + 9 * sw;
  const amp = (x: number) => energy * awayFrom(x, markL, markR);
  const breakX0 = RIGHT - 300;
  const breakX1 = RIGHT - 150;
  const threadGone = t >= 11.6;

  // The number.
  const toGrid = prog(t, 11.6, 1.5, curves.linear);
  // The count is done on the beat at 0:22.0.
  const count = 17.7 * prog(t, 13.0, 1.0, (x) => 1 - Math.pow(1 - x, 3));
  const toThread = prog(t, 18.0, 0.8, curves.linear);
  const statOut = 17.55;

  return (
    <AbsoluteFill>
      <BlackGround />
      <AbsoluteFill>

      {/* Headlines, one after the other in the same place */}
      <div style={{ position: "absolute", left: 128, top: 84 }}>
        <Headline at={0} out={5.5} size={100} lines={[["General", "speech", "AI", { w: "mishears", accent: true }, "it."]]} />
      </div>
      <div style={{ position: "absolute", left: 128, top: 84 }}>
        <Headline at={6.0} out={7.6} size={100} lines={[["One", { w: "letter.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 128, top: 84 }}>
        <Headline at={8.0} out={wordsOut} size={100} lines={[["A", "different", { w: "word.", accent: true }]]} />
      </div>

      {/* The two words */}
      <Rise at={2.0} out={wordsOut} style={{ position: "absolute", left: LEFT - 400, width: 800, top: 318, textAlign: "center" }}>
        <div style={{ fontFamily: font.latin, fontSize: 32, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 2 }}>Human transcript, and Rawi's caption</div>
        <TwoTone word={HUMAN} share={LAST_HUMAN} tone={color.cyan} k={prog(t, 6.0, 0.4)} size={264} />
      </Rise>
      <Rise at={4.0} out={wordsOut} style={{ position: "absolute", left: RIGHT - 400, width: 800, top: 318, textAlign: "center" }}>
        <div style={{ fontFamily: font.latin, fontSize: 32, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 2 }}>OpenAI gpt-transcribe wrote</div>
        <TwoTone word={OPENAI} share={LAST_OPENAI} tone={color.dangerOnDark} k={prog(t, 6.0, 0.4)} size={264} />
      </Rise>

      {/* What each one means */}
      <Rise at={8.2} out={wordsOut} style={{ position: "absolute", left: LEFT - 400, width: 800, top: 782, textAlign: "center" }}>
        <div style={{ fontFamily: font.latin, fontSize: 48, fontWeight: 500, color: color.white }}>
          <span style={{ color: color.cyan }}>Shouting,</span> upset, distress.
        </div>
      </Rise>
      <Rise at={8.6} out={wordsOut} style={{ position: "absolute", left: RIGHT - 400, width: 800, top: 782, textAlign: "center" }}>
        <div style={{ fontFamily: font.latin, fontSize: 48, fontWeight: 500, color: color.white }}>
          <span style={{ color: color.dangerOnDark }}>Loss,</span> upset, distress.
        </div>
      </Rise>
      <Label at={9.0} out={wordsOut} size={30} style={{ position: "absolute", left: 0, width: W, top: 880, textAlign: "center" }}>
        The English the app wrote from each caption
      </Label>


      {/* The thread */}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        {!threadGone && (
          <>
            <Stitch cx={cx} cy={y} sw={sw} angle={angle} color={color.white} />
            <ThreadLine d={humPath(-4, markL + 1, y, tf, amp)} sw={sw} color={color.white} />
          </>
        )}
        {!threadGone && split <= 0 && <ThreadLine d={humPath(markR - 1, W + 4, y, tf, amp)} sw={sw} color={color.white} />}
        {!threadGone && split > 0 && (
          <>
            <ThreadLine d={humPath(markR - 1, breakX0, y, tf, amp)} sw={sw} color={color.white} />
            <ThreadLine d={humPath(breakX1, W + 4, y, tf, amp)} sw={sw} color={color.white} />
            <rect
              x={breakX0}
              y={y - sw / 2 + split * 22}
              width={breakX1 - breakX0}
              height={sw}
              fill={mix(color.white, color.dangerOnDark, split)}
            />
          </>
        )}
        {threadGone && (
          <Dashes
            toGrid={toGrid}
            toThread={toThread}
            wrong={Math.round(count * 10)}
            fromY={S2_THREAD_Y}
            fromSw={S2_THREAD_SW}
            toY={S3_GATHER_Y}
            toSw={S3_GATHER_SW}
            time={t}
          />
        )}
      </svg>

      {/* The number */}
      <div style={{ position: "absolute", left: 128, top: 250 }}>
        <Headline at={12.0} out={statOut} size={64} weight={500} lines={[["Even", "OpenAI's", "model", "gets"]]} />
        <Rise at={13.0} out={statOut} dist={60}>
          <div
            style={{
              fontFamily: font.latin,
              fontSize: 310,
              fontWeight: 600,
              lineHeight: 1.08,
              letterSpacing: "-0.04em",
              color: color.white,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
            }}
          >
            {count.toFixed(1)}
            <span style={{ fontSize: 150, letterSpacing: 0, marginLeft: 10 }}>%</span>
          </div>
        </Rise>
        <Headline at={14.5} out={statOut} size={64} weight={500} lines={[["of", "words", { w: "wrong", color: color.dangerOnDark }]]} />
        <Label at={15.0} out={statOut} size={32} style={{ marginTop: 28 }}>
          OpenAI gpt-transcribe, on the Mixat test set
        </Label>
      </div>
      </AbsoluteFill>

      {/* Honesty labels */}
      <Label at={-9} out={wordsOut + 0.3} style={{ position: "absolute", left: 96, bottom: 118 }}>
        Real Emirati speech, from the Mixat dataset
      </Label>
      <Label at={4.0} out={wordsOut + 0.3} style={{ position: "absolute", left: 96, bottom: 72 }}>
        A chosen example, not typical accuracy.
      </Label>
    </AbsoluteFill>
  );
};

// Where scene 3 picks the thread up.
export const S3_GATHER_Y = 200;
export const S3_GATHER_SW = 10;
