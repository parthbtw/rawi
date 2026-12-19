// Scene 9, 2:56 to 3:24. The proof. Every number is from docs/benchmark.md,
// metric version 3: the share of words wrong on the two test sets. The thread
// crosses the frame three times, once for each model, and the bars are its
// thick lengths, drawn to one scale for both sets.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, clamp01, curves, lerp, prog, useT } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { ThreadLine, awayFrom, humPath, ring } from "../kit/Thread";
import { Enter, Headline, Label } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { S8_THREAD_Y } from "./Scene8";

type Row = { name: string; mixat: number; casablanca: number; ours?: boolean };
const ROWS: Row[] = [
  { name: "Rawi", mixat: 11.9, casablanca: 22.6, ours: true },
  { name: "Cohere Transcribe 2.0, before our training", mixat: 16.0, casablanca: 30.7 },
  { name: "OpenAI gpt-transcribe", mixat: 17.7, casablanca: 36.8 },
];

const X0 = 128;
/** Film px for one percentage point: the same for both test sets. */
const PX = 31;
/** The last row lies where scene 8 left the thread. */
const ROW_Y = [S8_THREAD_Y - 360, S8_THREAD_Y - 180, S8_THREAD_Y];
const GREY = "rgba(0,0,12,0.6)";
const BAR_GREY = "rgba(0,0,12,0.34)";
const LINE_SW = 3;

// Beats of the scene, in seconds from its start.
const ROWS_IN = [5.0, 4.0, 3.0]; // the others first, Rawi last and strongest
/**
 * The old name and the old numbers leave together. The new name arrives as
 * the bars move, and the new numbers fade in only as the bars land, so no
 * picture ever shows one test set's name over the other's numbers.
 */
const LABEL_SWAP = 9.0;
const SWITCH = LABEL_SWAP;
/** The old name and the old numbers start to leave here, and are gone before the new name arrives. */
const OLD_OUT = LABEL_SWAP - 0.5;
const CHART_OUT = 16.0;
const PEOPLE_IN = 17.0;
const ALL_THREE = 20.0;
const END = 28.0;
const BASE = 884;

// The camera never stands still on a held picture: it drifts slowly along
// the thread, the way the film reads. It drifts sideways and not in or out,
// because the renderer moves type up and down only a whole pixel at a time,
// so a slow push makes every line of type tick; sideways it glides.
const DRIFT_IN = 2.0;
/** px the chart drifts each way from its place: 2.4 px a second. */
const CHART_DRIFT = 17;
/** px the three phones drift each way from their place: 2 px a second. */
const PEOPLE_DRIFT = 11;
/** How far past the edges of the frame the threads reach, so a drift never shows their ends. */
const REACH = 6 + Math.max(CHART_DRIFT, PEOPLE_DRIFT) + 30;

/** Where the camera has drifted at time t, in px: positive moves the picture to the right. */
const drift = (t: number) => {
  if (t < CHART_OUT) return lerp(CHART_DRIFT, -CHART_DRIFT, clamp01((t - DRIFT_IN) / (CHART_OUT - DRIFT_IN)));
  if (t < PEOPLE_IN) return lerp(-CHART_DRIFT, PEOPLE_DRIFT, prog(t, CHART_OUT, PEOPLE_IN - CHART_OUT, curves.glide));
  return lerp(PEOPLE_DRIFT, -PEOPLE_DRIFT, clamp01((t - PEOPLE_IN) / (END - PEOPLE_IN)));
};

// The three phones and the captions written in them.
const PHONES = [1236, 1478, 1720];
const PHONE_W = 176;
const PHONE_H = 356;
const LINES = 4;
/** A new line starts in the first phone on every bar line, in the second a beat later, in the third a beat after that. */
const LINE_EVERY = 2.0;
const LINE_STEP = 0.5;

/** How hard each pass rings: when its bar lands on it, and when the numbers change. */
const hum = (t: number, i: number) => ring(t, [[ROWS_IN[i] + 0.9, 5], [SWITCH + 0.9, 4]], 1.2, 0.7);

/** What one row of the chart shows at time t. The value is the one printed; the bar's length is that value and nothing else. */
const rowAt = (t: number, row: Row, i: number) => {
  const grow = prog(t, ROWS_IN[i], 1.0, curves.standard);
  const swap = prog(t, SWITCH, 1.0, curves.standard);
  const leave = prog(t, CHART_OUT, 0.5, curves.leave);
  const value = lerp(row.mixat * grow, row.casablanca, swap);
  return {
    on: t >= ROWS_IN[i] && leave < 1,
    value,
    shown: clamp01((t - ROWS_IN[i]) / 0.25) * (1 - leave),
    length: value * PX * (1 - leave),
    thick: row.ours ? 30 : 20,
  };
};

/** The name and the number of one row. The bar itself is drawn with the thread it belongs to. */
const RowText: React.FC<{ row: Row; i: number }> = ({ row, i }) => {
  const t = useT();
  const { on, shown, length, thick } = rowAt(t, row, i);
  if (!on) return null;
  const y = ROW_Y[i];
  const size = row.ours ? 150 : 88;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: X0,
          // Under the thread, so a long name never meets the number that stands on it.
          top: y + thick / 2 + (row.ours ? 8 : 10),
          fontFamily: font.latin,
          fontSize: row.ours ? 50 : 36,
          fontWeight: row.ours ? 600 : 500,
          letterSpacing: "-0.01em",
          color: row.ours ? color.black : GREY,
          opacity: shown,
          whiteSpace: "nowrap",
        }}
      >
        {row.name}
      </div>
      {/* The number stands on the thread, just past the end of its bar. */}
      <div
        style={{
          position: "absolute",
          left: X0,
          top: Math.round(y - 14 - 0.852 * size),
          transform: `translateX(${length + (row.ours ? 28 : 22)}px)`,
          fontFamily: font.latin,
          fontSize: size,
          fontWeight: row.ours ? 600 : 500,
          lineHeight: 1,
          letterSpacing: "-0.035em",
          fontVariantNumeric: "tabular-nums",
          color: row.ours ? color.blue : GREY,
          opacity: shown,
          whiteSpace: "nowrap",
        }}
      >
        {/* The first number counts up with its bar, as the brief asks, and lands on the printed
            value as the bar lands: every number that stands still is the benchmark's. At the
            switch the old value leaves with the old name before the bars move, and the new one
            fades in as they land, so no number of one test set stands under the other's name. */}
        <Printed value={row.mixat * countUp(t, i)} opacity={1 - prog(t, OLD_OUT, 0.45, curves.leave)} size={size} />
        <Printed value={row.casablanca} opacity={prog(t, SWITCH + 0.6, 0.4, curves.standard)} size={size} over />
      </div>
    </>
  );
};

/** How far the first number has counted: with its bar, from zero to its printed value. */
const countUp = (t: number, i: number) => prog(t, ROWS_IN[i], 1.0, curves.standard);

const Printed: React.FC<{ value: number; opacity: number; size: number; over?: boolean }> = ({ value, opacity, size, over }) =>
  opacity <= 0 ? null : (
    <span style={{ position: over ? "absolute" : "relative", left: 0, top: 0, opacity, filter: opacity < 1 ? `blur(${(1 - opacity) * 6}px)` : undefined }}>
      {value.toFixed(1)}
      <span style={{ fontSize: size * 0.5, letterSpacing: 0, marginLeft: 6 }}>%</span>
    </span>
  );

/** One phone that rises out of the thread: `h` is how far it has risen. */
const phonePath = (cx: number, bottom: number, w: number, h: number, r0: number) => {
  if (h < 1) return `H${cx + w / 2}`;
  const r = Math.min(r0, h / 2, w / 2);
  const l = cx - w / 2;
  const rt = cx + w / 2;
  const top = bottom - h;
  // Along the bottom first, up the far side, over the top and down again, so the outline closes.
  return (
    `H${rt - r}Q${rt} ${bottom} ${rt} ${bottom - r}V${top + r}Q${rt} ${top} ${rt - r} ${top}` +
    `H${l + r}Q${l} ${top} ${l} ${top + r}V${bottom - r}Q${l} ${bottom} ${l + r} ${bottom}`
  );
};

export const Scene9: React.FC = () => {
  const t = useT();

  // The ground opens out of the thread of scene 8.
  const open = prog(t, -0.4, 0.9, curves.standard);

  // The camera drifts along the chart, steps back while it leaves, and drifts along the three phones.
  const camX = drift(t);

  // The thread passes three times. The lowest pass is the thread that was
  // already there; it comes back from the right for the second and from the
  // left for the first. They leave the same way when the chart is done.
  const back = 1 - prog(t, CHART_OUT + 0.1, 0.7, curves.glide);
  const pass2 = Math.min(prog(t, 1.0, 0.9, curves.glide), back);
  const pass1 = Math.min(prog(t, 1.7, 0.9, curves.glide), back);
  // After the chart the lowest pass sinks to the floor the three phones stand on.
  const sink = prog(t, CHART_OUT + 0.2, 0.8, curves.glide);
  const floorY = lerp(ROW_Y[2], BASE, sink);
  const calm = 1 - prog(t, CHART_OUT + 0.3, 0.7, curves.standard);
  const rise = (i: number) => PHONE_H * prog(t, PEOPLE_IN + 0.3 + i * 0.5, 0.9, curves.glide);
  // On the floor the thread hums again, and rings when each phone has risen and when all three have their captions.
  // The phones are the stitch here: the thread is still where it meets them.
  const floorHum =
    prog(t, PEOPLE_IN, 1.0, curves.standard) *
    ring(t, [[PEOPLE_IN + 1.2, 3], [PEOPLE_IN + 1.7, 3], [PEOPLE_IN + 2.2, 3], [ALL_THREE, 3]], 1.2, 0.7);
  const firstPhone = PHONES[0] - PHONE_W / 2;
  const floor =
    sink < 1
      ? humPath(-REACH, W + REACH, floorY, t, () => hum(t, 2) * calm)
      : humPath(-REACH, firstPhone, BASE, t, (x) => floorHum * awayFrom(x, firstPhone, W, 220)) +
        PHONES.map((cx, i) => phonePath(cx, BASE, PHONE_W, rise(i), 34)).join("") +
        `H${W + REACH}`;
  const floorSw = lerp(LINE_SW, 10, prog(t, CHART_OUT + 0.3, 0.7, curves.standard));
  /** Each bar lies on its pass and moves with it. */
  const passY = [ROW_Y[0], ROW_Y[1], floorY];
  const passHum = (i: number) => hum(t, i) * (i === 2 ? calm : 1);

  return (
    <AbsoluteFill style={{ clipPath: open < 1 ? `inset(${(S8_THREAD_Y - 6) * (1 - open)}px 0 ${(H - S8_THREAD_Y - 6) * (1 - open)}px 0)` : undefined }}>
      <SkyGround poolX={1300} poolY={520} />

      <div style={{ position: "absolute", inset: 0, transform: `translateX(${camX}px)` }}>
        {/* The three passes of the thread */}
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          <ThreadLine d={humPath(-REACH, W + REACH, ROW_Y[0], t, () => hum(t, 0))} sw={LINE_SW} color={color.black} drawn={pass1} />
          <ThreadLine d={humPath(W + REACH, -REACH, ROW_Y[1], t, () => hum(t, 1))} sw={LINE_SW} color={color.black} drawn={pass2} />
          <ThreadLine d={floor} sw={floorSw} color={color.black} />
          {/* The bars: thick lengths of the thread. Each starts at zero and ends on its value, and hums with the pass it lies on. */}
          {ROWS.map((row, i) => {
            const { on, shown, length, thick } = rowAt(t, row, i);
            if (!on || length <= 0) return null;
            return (
              <path
                key={row.name}
                d={humPath(X0, X0 + length, passY[i], t, () => passHum(i))}
                fill="none"
                stroke={row.ours ? color.blue : BAR_GREY}
                strokeWidth={thick}
                strokeLinecap="butt"
                strokeLinejoin="round"
                opacity={shown}
              />
            );
          })}
          {PHONES.map((cx, i) => {
            // Captions being written in each phone: Arabic from the right, its English under it.
            if (rise(i) < PHONE_H) return null;
            return Array.from({ length: LINES }, (_, n) => {
              const at = ALL_THREE + i * LINE_STEP + n * LINE_EVERY;
              const a = prog(t, at, 0.5, curves.standard);
              const b = prog(t, at + 0.2, 0.5, curves.standard);
              const top = BASE - 300 + n * 66;
              const w = [104, 82, 96][(n + i) % 3];
              return (
                <g key={`${cx}-${n}`}>
                  <rect x={cx + 52 - w * a} y={top} width={w * a} height={12} fill={color.black} />
                  <rect x={cx - 52} y={top + 28} width={(w - 22) * b} height={12} fill={color.blue} />
                </g>
              );
            });
          })}
        </svg>

        {/* What is measured */}
        <div style={{ position: "absolute", left: X0, top: 64, opacity: 1 - prog(t, CHART_OUT, 0.5, curves.leave) }}>
          <Headline
            at={0.5}
            size={72}
            color={color.black}
            accent={color.blue}
            gap={0.1}
            lineHeight={1.14}
            lines={[["Words", "wrong,", "on", "real", "Emirati", "speech."], [{ w: "Lower", accent: true }, { w: "is", accent: true }, { w: "better.", accent: true }]]}
          />
        </div>

        {/* Which test. The second name is in place and sharp before the numbers start to move. */}
        <Enter at={3.0} out={OLD_OUT} dist={20} style={{ position: "absolute", right: 128, top: 152, textAlign: "right" }}>
          <div style={{ fontFamily: font.latin, fontSize: 50, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Mixat test set</div>
        </Enter>
        <Enter at={LABEL_SWAP} out={CHART_OUT} dist={20} style={{ position: "absolute", right: 128, top: 152, textAlign: "right" }}>
          <div style={{ fontFamily: font.latin, fontSize: 50, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Casablanca Emirati test set</div>
        </Enter>

        {ROWS.map((row, i) => (
          <RowText key={row.name} row={row} i={i} />
        ))}

        {/* What makes the numbers fair, as large as the test set's name. */}
        <Label at={6.5} out={CHART_OUT} size={50} weight={600} color={color.black} style={{ position: "absolute", left: X0, top: 852 }}>
          Never trained on these tests.
        </Label>
        <Label at={6.8} out={CHART_OUT} size={32} color="rgba(0,0,12,0.78)" style={{ position: "absolute", left: X0, top: 926 }}>
          Trained on other clips from the same two collections.
        </Label>

        {/* The people test */}
        <div style={{ position: "absolute", left: X0, top: 250 }}>
          <Headline
            at={PEOPLE_IN}
            size={66}
            color={color.black}
            gap={0.09}
            lineHeight={1.16}
            lines={[["Three", "people", "who", "speak"], ["Emirati", "Arabic", "tried", "it"], ["on", "their", "own", "phones."]]}
          />
        </div>
        <div style={{ position: "absolute", left: X0, top: 560 }}>
          <Headline
            at={ALL_THREE}
            size={50}
            weight={500}
            color={color.blue}
            gap={0.07}
            lineHeight={1.2}
            lines={[["All", "three", "got", "captions", "and", "English"], ["for", "their", "own", "speech."]]}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
