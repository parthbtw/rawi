// Scene 9, 2:56 to 3:24. The proof. Every number is from docs/benchmark.md,
// metric version 3: the share of words wrong on the two test sets. The thread
// crosses the frame three times, once for each model, and the bars are its
// thick lengths, drawn to one scale for both sets.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, clamp01, curves, lerp, prog, useT } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { ThreadLine, humPath, ring } from "../kit/Thread";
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
/** Width the bar is drawn at before it is scaled to its value. */
const BAR_FULL = 40 * PX;

// Beats of the scene, in seconds from its start.
const ROWS_IN = [5.0, 4.0, 3.0]; // the others first, Rawi last and strongest
const SWITCH = 10.0;
const CHART_OUT = 16.0;
const PEOPLE_IN = 17.0;
const ALL_THREE = 20.0;
const BASE = 884;

const Bar: React.FC<{ row: Row; i: number }> = ({ row, i }) => {
  const t = useT();
  const grow = prog(t, ROWS_IN[i], 1.0, curves.standard);
  const swap = prog(t, SWITCH, 1.0, curves.standard);
  const leave = prog(t, CHART_OUT, 0.5, curves.leave);
  const value = lerp(row.mixat * grow, row.casablanca, swap);
  const shown = clamp01((t - ROWS_IN[i]) / 0.25) * (1 - leave);
  if (t < ROWS_IN[i] || leave >= 1) return null;
  const y = ROW_Y[i];
  const thick = row.ours ? 30 : 20;
  const length = value * PX * (1 - leave);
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
      {/* The bar: a thick length of the thread. Its length is a scale, so it grows without stepping. */}
      <div
        style={{
          position: "absolute",
          left: X0,
          top: y - thick / 2,
          width: BAR_FULL,
          height: thick,
          background: row.ours ? color.blue : BAR_GREY,
          opacity: shown,
          transform: `scaleX(${length / BAR_FULL})`,
          transformOrigin: "0 50%",
        }}
      />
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
        {value.toFixed(1)}
        <span style={{ fontSize: size * 0.5, letterSpacing: 0, marginLeft: 6 }}>%</span>
      </div>
    </>
  );
};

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
  const PHONES = [1236, 1478, 1720];
  const PHONE_H = 356;

  // The ground opens out of the thread of scene 8.
  const open = prog(t, -0.4, 0.9, curves.standard);

  // The thread passes three times. The lowest pass is the thread that was
  // already there; it comes back from the right for the second and from the
  // left for the first. They leave the same way when the chart is done.
  const back = 1 - prog(t, CHART_OUT + 0.1, 0.7, curves.glide);
  const pass2 = Math.min(prog(t, 1.0, 0.9, curves.glide), back);
  const pass1 = Math.min(prog(t, 1.7, 0.9, curves.glide), back);
  // Each pass rings when its bar lands on it, and when the numbers change.
  const hum = (i: number) => ring(t, [[ROWS_IN[i] + 0.9, 5], [SWITCH + 0.9, 4]], 1.2, 0.7);
  // After the chart the lowest pass sinks to the floor the three phones stand on.
  const sink = prog(t, CHART_OUT + 0.2, 0.8, curves.glide);
  const floorY = lerp(ROW_Y[2], BASE, sink);
  const calm = 1 - prog(t, CHART_OUT + 0.3, 0.7, curves.standard);
  const rise = (i: number) => PHONE_H * prog(t, PEOPLE_IN + 0.3 + i * 0.5, 0.9, curves.glide);
  const floor =
    sink < 1
      ? humPath(-6, W + 6, floorY, t, () => hum(2) * calm)
      : `M-6 ${BASE}` + PHONES.map((cx, i) => phonePath(cx, BASE, 176, rise(i), 34)).join("") + `H${W + 6}`;
  const floorSw = lerp(LINE_SW, 10, prog(t, CHART_OUT + 0.3, 0.7, curves.standard));

  return (
    <AbsoluteFill style={{ clipPath: open < 1 ? `inset(${(S8_THREAD_Y - 6) * (1 - open)}px 0 ${(H - S8_THREAD_Y - 6) * (1 - open)}px 0)` : undefined }}>
      <SkyGround poolX={1300} poolY={520} />

      {/* The three passes of the thread */}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={humPath(-6, W + 6, ROW_Y[0], t, () => hum(0))} sw={LINE_SW} color={color.black} drawn={pass1} />
        <ThreadLine d={humPath(W + 6, -6, ROW_Y[1], t, () => hum(1))} sw={LINE_SW} color={color.black} drawn={pass2} />
        <ThreadLine d={floor} sw={floorSw} color={color.black} />
        {PHONES.map((cx, i) => {
          // Captions being written in each phone: Arabic from the right, its English under it.
          if (rise(i) < PHONE_H) return null;
          return [0, 1, 2].map((n) => {
            const at = ALL_THREE + i * 0.45 + n * 2.1;
            const a = prog(t, at, 0.5, curves.standard);
            const b = prog(t, at + 0.2, 0.5, curves.standard);
            const top = BASE - 286 + n * 78;
            const w = [104, 82, 96][(n + i) % 3];
            return (
              <g key={`${cx}-${n}`}>
                <rect x={cx + 52 - w * a} y={top} width={w * a} height={12} fill={color.black} />
                <rect x={cx - 52} y={top + 30} width={(w - 22) * b} height={12} fill={color.blue} />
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

      {/* Which test */}
      <Enter at={3.0} out={SWITCH - 0.1} dist={20} style={{ position: "absolute", right: 128, top: 152, textAlign: "right" }}>
        <div style={{ fontFamily: font.latin, fontSize: 50, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Mixat test set</div>
      </Enter>
      <Enter at={SWITCH + 0.2} out={CHART_OUT} dist={20} style={{ position: "absolute", right: 128, top: 152, textAlign: "right" }}>
        <div style={{ fontFamily: font.latin, fontSize: 50, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Casablanca Emirati test set</div>
      </Enter>

      {ROWS.map((row, i) => (
        <Bar key={row.name} row={row} i={i} />
      ))}

      <Label at={6.5} out={CHART_OUT} size={30} color="rgba(0,0,12,0.78)" style={{ position: "absolute", left: X0, top: 874 }}>
        Never trained on these tests. Trained on other clips from the same two collections.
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
    </AbsoluteFill>
  );
};
