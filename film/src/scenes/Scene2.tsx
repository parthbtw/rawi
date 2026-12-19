// Scene 2, 0:08 to 0:26. The problem: one real word, one wrong letter, then
// the number. Black ground. The Arabic comes from the Mixat transcript and
// from the saved captions in apps/web/lib/study/captions.json.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, arrive, clamp01, curves, lerp, mix, prog, rand, useT } from "../kit/core";
import { BlackGround } from "../kit/Ground";
import { Stitch, ThreadLine, awayFrom, humLine, humPath, ring, stepY } from "../kit/Thread";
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
// A thousand words as a thousand short pieces of thread, ten rows of a
// hundred, hanging under the thread they came from. 177 of them are wrong:
// 17.7 percent, the word error rate of OpenAI's model on the Mixat test set
// (docs/benchmark.md). Which pieces are marked is a drawing, the share is
// the number.
// ---------------------------------------------------------------------------
const N = 1000;
const COLS = 100;
const ROWS = 10;
const PITCH_X = 18;
const PITCH_Y = 19;
const DASH_W = 13;
const DASH_H = 5;
const GRID_X = Math.round((W - ((COLS - 1) * PITCH_X + DASH_W)) / 2);
/** How far under the thread the first row hangs. */
const HANG = 26;
/** How far a wrong piece drops out of its row. */
const DROP = 5;

// Eighteen wrong pieces in each of the first seven rows and seventeen in the
// last three: 177.
const wrongPiece: boolean[] = new Array(N).fill(false);
const wrongInRow: number[] = [];
for (let r = 0; r < ROWS; r++) {
  const n = r < 7 ? 18 : 17;
  wrongInRow.push(n);
  Array.from({ length: COLS }, (_, c) => c)
    .map((c) => ({ c, k: rand(r * 131 + c * 7 + 3) }))
    .sort((x, y) => x.k - y.k)
    .slice(0, n)
    .forEach((o) => (wrongPiece[r * COLS + o.c] = true));
}
/** rank[i] is the place of piece i in the order in which pieces turn wrong. */
const rank: number[] = new Array(N).fill(N);
Array.from({ length: N }, (_, i) => i)
  .filter((i) => wrongPiece[i])
  .map((i) => ({ i, k: rand(i * 3 + 7) }))
  .sort((x, y) => x.k - y.k)
  .forEach((o, place) => (rank[o.i] = place));
/** The column of each piece once the wrong ones have run to the end of their row. */
const sortedCol: number[] = new Array(N).fill(0);
for (let r = 0; r < ROWS; r++) {
  let right = 0;
  let wrong = 0;
  for (let c = 0; c < COLS; c++) {
    const i = r * COLS + c;
    if (wrongPiece[i]) sortedCol[i] = COLS - wrongInRow[r] + wrong++;
    else sortedCol[i] = right++;
  }
}

type DashesProps = {
  /** 0: lying on the thread. 1: hanging in ten rows. */
  unravel: number;
  /** How many pieces are marked wrong. */
  wrong: number;
  /** 0 to 1: the wrong pieces drop out of their rows. */
  drop: number;
  /** 0 to 1: the wrong pieces run to the end of their rows. */
  sort: number;
  /** 0: in the rows. 1: pulled tight into one thread again. */
  gather: number;
  fromY: number;
  fromSw: number;
  toY: number;
  toSw: number;
  /** Seconds, for the slow band of light that runs over the held pieces. */
  time?: number;
};

export const Dashes: React.FC<DashesProps> = ({ unravel, wrong, drop, sort, gather, fromY, fromSw, toY, toSw, time = 0 }) => {
  const seg = W / COLS;
  const white: React.ReactNode[] = [];
  const red: React.ReactNode[] = [];
  for (let i = 0; i < N; i++) {
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    const isWrong = rank[i] < wrong;
    // Leaving the thread: a wave from left to right; at each place the piece
    // for the lowest row goes first.
    const d1 = (c / COLS) * 0.5 + ((ROWS - 1 - r) / ROWS) * 0.22;
    const a = curves.fly(clamp01((unravel - d1) / 0.28));
    // Running along the row to the sorted place, the lower rows a little later.
    const s = curves.fly(clamp01((sort - (r / ROWS) * 0.22 - (wrongPiece[i] ? 0 : 0.06)) / 0.72));
    const col = lerp(c, sortedCol[i], s);
    const gx = GRID_X + col * PITCH_X;
    const gy = fromY + HANG + r * PITCH_Y + (isWrong ? DROP * drop : 0);
    // Pulled tight: the rows next to the thread go first.
    const u = clamp01((gather - (r / ROWS) * 0.42 - (col / COLS) * 0.1) / 0.48);
    const b = curves.fly(u);
    let x = lerp(c * seg, gx, a);
    let y = lerp(fromY - fromSw / 2, gy, a);
    let w = lerp(seg + 0.6, DASH_W, a);
    let h = lerp(fromSw, DASH_H, a);
    if (u > 0) {
      x = lerp(x, col * seg, b);
      y = lerp(y, toY - toSw / 2, b);
      w = lerp(w, seg + 0.6, b);
      h = lerp(h, toSw, b);
    }
    const fill = isWrong ? mix(color.dangerOnDark, color.white, b) : color.white;
    // Light runs slowly over the cloth of pieces, corner to corner.
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (time * 0.6 - c * 0.011 - r * 0.045));
    const held = isWrong ? 1 : 0.6 + 0.4 * wave;
    const node = <rect key={i} x={x} y={y} width={w} height={h} fill={fill} opacity={lerp(lerp(1, held, a), 1, b)} />;
    (isWrong ? red : white).push(node);
  }
  return (
    <>
      {white}
      {red}
    </>
  );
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

// ---------------------------------------------------------------------------
// "One letter." On the split sound at 0:14.0 the frame splits open along the
// thread. The upper half, with the two words, goes up; the lower half goes
// down; the gap between them is navy, and the thread runs on through it,
// whole. Light shards of thread fly from the seam, most of them from under
// the wrong letter. The meanings then arrive inside the gap, on navy, as the
// storyboard has it, and the gap goes dark when the example leaves.
// ---------------------------------------------------------------------------
const GAP_AT = 6.0;
/** Fast, with a soft landing: the gap is widest at 0:14.34. */
const GAP_OPEN = 0.34;
/** Then it gives back a little and is settled at 0:14.94. */
const GAP_GIVE = 0.6;
const UP_PEAK = 52;
const UP_REST = 40;
const DOWN_PEAK = 204;
const DOWN_REST = 176;
/** Where the crack starts: on the thread, under the wrong letter. */
const CRACK_X = 1140;
/** The mark sits on the thread under the first word; no shard comes from it. */
const MARK_CLEAR: [number, number] = [430, 700];

type Shard = {
  x: number;
  /** Direction of flight in radians: 0 is right, positive is down. */
  dir: number;
  dist: number;
  len: number;
  th: number;
  /** Turn over the flight, in degrees. */
  spin: number;
  life: number;
  delay: number;
  tint: string;
  /** The slow ones float on in the gap: px and degrees a second. */
  drift?: [number, number];
  turn?: number;
};

const SHARDS: Shard[] = [];
for (let i = 0; i < 36; i++) {
  const near = i < 14;
  let x = near ? CRACK_X + (rand(i * 29 + 1) - 0.5) * 230 : 70 + rand(i * 31 + 2) * 1780;
  if (x > MARK_CLEAR[0] && x < MARK_CLEAR[1]) x += MARK_CLEAR[1] - MARK_CLEAR[0];
  const down = rand(i * 43 + 3) < 0.64;
  const spread = (rand(i * 47 + 4) - 0.5) * 2.1;
  const pick = rand(i * 53 + 6);
  SHARDS.push({
    x,
    dir: (down ? Math.PI / 2 : -Math.PI / 2) + spread,
    // Upward ones stay short, under the words; downward ones cross the gap.
    dist: down ? 80 + rand(i * 59 + 7) * 170 : 22 + rand(i * 59 + 7) * 34,
    len: (near ? 26 : 16) + rand(i * 61 + 8) * 40,
    th: 2 + rand(i * 67 + 9) * 2.6,
    spin: (rand(i * 71 + 10) - 0.5) * 140,
    life: 0.42 + rand(i * 73 + 11) * 0.2,
    delay: Math.min(0.1, Math.abs(x - CRACK_X) / 12000),
    tint: near && pick < 0.22 ? color.dangerOnDark : pick < 0.38 ? color.cyan : color.white,
  });
}
// Eight slow shards that drift and turn in the gap until the meanings come.
for (let i = 0; i < 8; i++) {
  const side = i % 2 === 0 ? 1 : -1;
  const x = CRACK_X + (rand(i * 83 + 12) - 0.5) * 900;
  SHARDS.push({
    x: x > MARK_CLEAR[0] && x < MARK_CLEAR[1] ? x + 300 : x,
    dir: side > 0 ? 0.25 + rand(i * 89 + 13) * 0.45 : Math.PI - 0.25 - rand(i * 89 + 13) * 0.45,
    dist: 40 + rand(i * 97 + 14) * 70,
    len: 34 + rand(i * 101 + 15) * 30,
    th: 2.4 + rand(i * 103 + 16) * 1.6,
    spin: (12 + rand(i * 131 + 21) * 16) * side,
    life: 2.25,
    delay: 0,
    tint: rand(i * 107 + 17) < 0.35 ? color.cyan : color.white,
    drift: [side * (8 + rand(i * 109 + 18) * 12), 2 + rand(i * 113 + 19) * 5],
    turn: side * (10 + rand(i * 127 + 20) * 16),
  });
}

/** The shards, at scene second t. A shard is a thin sliver of thread: flat at its head, pointed at its tail. */
const Shards: React.FC<{ t: number; y: number }> = ({ t, y }) => (
  <>
    {SHARDS.map((s, i) => {
      const e = t - GAP_AT - s.delay;
      if (e <= 0 || e >= s.life) return null;
      const u = e / s.life;
      let x: number;
      let yy: number;
      let rot: number;
      let o: number;
      if (s.drift) {
        const fly = 1 - Math.pow(1 - clamp01(e / 0.4), 3);
        x = s.x + Math.cos(s.dir) * s.dist * fly + s.drift[0] * Math.max(0, e - 0.15);
        yy = y + Math.sin(s.dir) * s.dist * fly + s.drift[1] * Math.max(0, e - 0.15);
        // They lie along the thread, as pieces of it, and turn slowly.
        rot = s.spin * fly + (s.turn ?? 0) * e;
        o = 0.85 * clamp01(e / 0.05) * (1 - prog(e, 1.6, 0.62, curves.standard));
      } else {
        const fly = 1 - Math.pow(1 - u, 3);
        x = s.x + Math.cos(s.dir) * s.dist * fly;
        yy = y + Math.sin(s.dir) * s.dist * fly;
        rot = (s.dir * 180) / Math.PI + s.spin * fly;
        o = clamp01(e / 0.04) * Math.pow(1 - u, 1.4);
      }
      const l = s.len * (s.drift ? 1 : 1 - 0.35 * u);
      const h = s.th / 2;
      return (
        <polygon
          key={i}
          points={`${(l / 2).toFixed(2)},${(-h).toFixed(2)} ${(l / 2).toFixed(2)},${h.toFixed(2)} ${(-l / 2).toFixed(2)},0`}
          fill={s.tint}
          opacity={o}
          transform={`translate(${x.toFixed(2)} ${yy.toFixed(2)}) rotate(${rot.toFixed(2)})`}
        />
      );
    })}
  </>
);

// Seconds in the scene. The count lands on 0:22.0, the wrong pieces gather on 0:24.0.
const UNRAVEL_AT = 11.6;
const COUNT_AT = 13.0;
const SLAM_AT = 14.0;
const SORT_AT = 16.0;
const GATHER_AT = 18.0;
const CORE_SW = 3;
const DIGITS = 560;
const DIGITS_TOP = 211;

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

  // "One letter.": the thread snags under the wrong letter. It stays one
  // thread: the piece under the letter drops and two risers hold it. It pulls
  // straight again when the example leaves.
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
  const RISER = 18;
  const dip = split * 22;
  const snagY = (x: number) => {
    if (dip <= 0 || x <= breakX0 || x >= breakX1) return y;
    if (x < breakX0 + RISER) return stepY(x, breakX0, breakX0 + RISER, y, y + dip);
    if (x > breakX1 - RISER) return stepY(x, breakX1 - RISER, breakX1, y + dip, y);
    return y + dip;
  };
  // The thread lies still around the snag, so the dropped piece reads clearly.
  const ampSnag = (x: number) => amp(x) * lerp(1, awayFrom(x, breakX0, breakX1, 120), split);
  const threadGone = t >= UNRAVEL_AT;

  // The number. The thread lets go of a thousand pieces and stays, thin, where it was.
  const unravel = prog(t, UNRAVEL_AT, 1.2, curves.linear);
  // The count runs at one speed and its last tick is on the beat at 0:22.0.
  const count = 17.7 * prog(t, COUNT_AT, SLAM_AT - COUNT_AT, curves.linear);
  const landed = t >= SLAM_AT ? 1 : 0;
  const punch = lerp(0.93, 1, prog(t, SLAM_AT, 0.14, curves.settle));
  const drop = prog(t, SLAM_AT, 0.12, curves.settle);
  const sort = prog(t, SORT_AT, 0.9, curves.linear);
  const gather = prog(t, GATHER_AT, 0.8, curves.linear);
  const statOut = 17.55;
  const statGone = prog(t, statOut, 0.45, curves.leave);
  // The thin thread rings when the number lands and when the wrong pieces gather.
  const coreY = lerp(S2_THREAD_Y, S3_GATHER_Y, prog(t, GATHER_AT, 0.42, curves.fly));
  const coreHum = ring(t, [[SLAM_AT, 7], [SORT_AT, 4]], 1.3) * (1 - prog(t, GATHER_AT - 0.2, 0.3, curves.standard));

  // The split. The halves stay apart while the example is on screen; the gap
  // goes dark with the words when they leave, before the thread lets go.
  const gapOpen = prog(t, GAP_AT, GAP_OPEN, curves.settle);
  const gapGive = prog(t, GAP_AT + GAP_OPEN, GAP_GIVE, curves.breathe);
  const gapUp = UP_PEAK * gapOpen - (UP_PEAK - UP_REST) * gapGive;
  const gapDown = DOWN_PEAK * gapOpen - (DOWN_PEAK - DOWN_REST) * gapGive;
  const gapOn = 1 - prog(t, wordsOut, 0.45, curves.leave);
  const gapShown = t > GAP_AT && gapOn > 0;
  // Light inside the gap: bright at the crack, then two soft pools of the
  // app's blue that drift slowly along the thread and breathe, so the held
  // picture keeps changing.
  const since = Math.max(0, t - GAP_AT);
  const flash = 1 - prog(t, GAP_AT, 0.6, curves.standard);
  const poolA = (0.3 + 0.26 * flash) * (1 + 0.2 * Math.sin((2 * Math.PI * since) / 2.6));
  const poolB = 0.17 * (1 + 0.28 * Math.sin((2 * Math.PI * since) / 3.4 + 1.1));
  const blue = (a: number) => `rgba(3,114,201,${a.toFixed(3)})`;
  const gapLight = [
    `radial-gradient(760px 124px at ${(CRACK_X - 84 * since).toFixed(1)}px ${S2_THREAD_Y}px, ${blue(poolA)} 0%, ${blue(0)} 100%)`,
    `radial-gradient(920px 170px at ${(LEFT + 70 * since).toFixed(1)}px ${S2_THREAD_Y + 70}px, ${blue(poolB)} 0%, ${blue(0)} 100%)`,
  ].join(", ");

  return (
    <AbsoluteFill>
      <BlackGround />
      <AbsoluteFill>

      {/* The gap, navy, with the meanings inside it */}
      {gapShown && (
        <AbsoluteFill
          style={{
            backgroundColor: color.navy,
            backgroundImage: gapLight,
            clipPath: `inset(${(S2_THREAD_Y - gapUp).toFixed(2)}px 0px ${(H - S2_THREAD_Y - gapDown).toFixed(2)}px 0px)`,
            opacity: gapOn,
          }}
        >
          {/* What each one means */}
          <Rise at={8.2} out={wordsOut} style={{ position: "absolute", left: LEFT - 400, width: 800, top: 782, textAlign: "center" }}>
            <div style={{ fontFamily: font.latin, fontSize: 48, fontWeight: 500, color: color.white }}>
              <span style={{ color: color.cyan }}>Shouting,</span> upset, distress.
            </div>
          </Rise>
          <Rise at={8.6} out={wordsOut} style={{ position: "absolute", left: RIGHT - 400, width: 800, top: 782, textAlign: "center" }}>
            <div style={{ fontFamily: font.latin, fontSize: 48, fontWeight: 500, color: color.white }}>
              <span style={{ color: color.dangerOnDark }}>Loss,</span> upset, distress, ...
            </div>
          </Rise>
          <Label at={9.0} out={wordsOut} size={30} style={{ position: "absolute", left: 0, width: W, top: 850, textAlign: "center" }}>
            The English the app wrote from each caption
          </Label>
        </AbsoluteFill>
      )}

      {/* Light shards from the seam */}
      {t > GAP_AT && t < GAP_AT + 2.4 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
          <Shards t={t} y={S2_THREAD_Y} />
        </svg>
      )}

      {/* The upper half: headlines, one after the other in the same place, and the two words */}
      <AbsoluteFill style={{ transform: gapUp > 0 ? `translateY(${(-gapUp).toFixed(2)}px)` : undefined }}>
        <div style={{ position: "absolute", left: 128, top: 84 }}>
          <Headline at={0} out={5.5} size={100} lines={[["General", "speech", "AI", { w: "mishears", accent: true }, "it."]]} />
        </div>
        <div style={{ position: "absolute", left: 128, top: 84 }}>
          <Headline at={6.0} out={7.6} size={100} lines={[["One", { w: "letter.", accent: true }]]} />
        </div>
        <div style={{ position: "absolute", left: 128, top: 84 }}>
          <Headline at={8.0} out={wordsOut} size={100} lines={[["A", "different", { w: "word.", accent: true }]]} />
        </div>

        <Rise at={2.0} out={wordsOut} style={{ position: "absolute", left: LEFT - 400, width: 800, top: 318, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 32, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 2 }}>Human transcript, and Rawi's caption</div>
          <TwoTone word={HUMAN} share={LAST_HUMAN} tone={color.cyan} k={prog(t, 6.0, 0.4)} size={264} />
        </Rise>
        <Rise at={4.0} out={wordsOut} style={{ position: "absolute", left: RIGHT - 400, width: 800, top: 318, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 32, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 2 }}>OpenAI gpt-transcribe wrote</div>
          <TwoTone word={OPENAI} share={LAST_OPENAI} tone={color.dangerOnDark} k={prog(t, 6.0, 0.4)} size={264} />
        </Rise>
      </AbsoluteFill>

      {/* The thread */}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        {!threadGone && (
          <>
            <Stitch cx={cx} cy={y} sw={sw} angle={angle} color={color.white} />
            <ThreadLine d={humPath(-4, markL + 1, y, tf, amp)} sw={sw} color={color.white} />
          </>
        )}
        {!threadGone && <ThreadLine d={humLine(markR - 1, W + 4, snagY, tf, ampSnag, 2)} sw={sw} color={color.white} />}
        {!threadGone && split > 0 && (
          <ThreadLine
            d={humLine(breakX0 + RISER, breakX1 - RISER, snagY, tf, ampSnag, 2)}
            sw={sw}
            color={mix(color.white, color.dangerOnDark, split)}
          />
        )}
        {threadGone && (
          <>
            <ThreadLine d={humPath(-4, W + 4, coreY, tf, () => coreHum)} sw={CORE_SW} color={color.white} />
            <Dashes
              unravel={unravel}
              wrong={Math.round(count * 10)}
              drop={drop}
              sort={sort}
              gather={gather}
              fromY={S2_THREAD_Y}
              fromSw={S2_THREAD_SW}
              toY={S3_GATHER_Y}
              toSw={S3_GATHER_SW}
              time={t}
            />
          </>
        )}
      </svg>

      {/* The number, standing on the thread */}
      <div style={{ position: "absolute", left: 124, top: 146 }}>
        <Headline at={12.0} out={statOut} size={72} weight={500} lines={[["Even", "OpenAI's", "model", "gets"]]} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 108,
          top: DIGITS_TOP,
          display: "flex",
          alignItems: "baseline",
          opacity: prog(t, COUNT_AT - 0.05, 0.15, curves.linear) * (1 - statGone),
          transform: `scale(${punch})`,
          transformOrigin: "0% 76%",
          filter: statGone > 0 ? `blur(${statGone * 8}px)` : undefined,
          whiteSpace: "nowrap",
        }}
      >
        <span
          style={{
            fontFamily: font.latin,
            fontSize: DIGITS,
            fontWeight: 600,
            lineHeight: 1,
            letterSpacing: "-0.04em",
            color: color.white,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {count.toFixed(1)}
        </span>
        <span style={{ fontFamily: font.latin, fontSize: DIGITS * 0.46, fontWeight: 600, lineHeight: 1, color: color.white, marginLeft: 14 }}>%</span>
        <span
          style={{
            fontFamily: font.latin,
            fontSize: 92,
            fontWeight: 600,
            lineHeight: 1.04,
            letterSpacing: "-0.028em",
            color: color.white,
            marginLeft: 44,
            opacity: landed,
            display: "inline-block",
            // Two lines: the lower one shares the number's baseline.
            position: "relative",
            top: -96,
          }}
        >
          of words
          <br />
          <span style={{ color: color.dangerOnDark }}>wrong</span>
        </span>
      </div>
      <Label at={SLAM_AT} out={statOut} size={32} style={{ position: "absolute", left: 124, top: 982 }}>
        OpenAI gpt-transcribe, on the Mixat test set
      </Label>
      </AbsoluteFill>

      {/* Honesty labels */}
      <Label at={-9} out={5.6} style={{ position: "absolute", left: 96, bottom: 112 }}>
        Real Emirati speech, from the Mixat dataset
      </Label>
      <Label at={4.0} out={wordsOut + 0.3} style={{ position: "absolute", left: 96, bottom: 66 }}>
        A chosen example, not typical accuracy.
      </Label>
    </AbsoluteFill>
  );
};

// Where scene 3 picks the thread up.
export const S3_GATHER_Y = 200;
export const S3_GATHER_SW = 10;
