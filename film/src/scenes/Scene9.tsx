// Scene 9, 2:56 to 3:24. The proof. Every number is from docs/benchmark.md,
// metric version 3: the share of words wrong on the two test sets. The bars
// are lengths of the thread, drawn to one scale for both sets.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, clamp01, curves, lerp, prog, useT } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { ThreadLine } from "../kit/Thread";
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
const ROW_Y = [520, 700, 880];
const GREY = "rgba(0,0,12,0.56)";
const BAR_GREY = "rgba(0,0,12,0.3)";

// Beats of the scene, in seconds from its start.
const ROWS_IN = [5.0, 4.0, 3.0]; // the others first, Rawi last and strongest
const SWITCH = 11.0;
const CHART_OUT = 18.0;
const PEOPLE_IN = 19.0;
const ALL_THREE = 22.0;

const Bar: React.FC<{ row: Row; i: number }> = ({ row, i }) => {
  const t = useT();
  const grow = prog(t, ROWS_IN[i], 1.0, curves.standard);
  const swap = prog(t, SWITCH, 1.0, curves.standard);
  const value = lerp(row.mixat * grow, row.casablanca, swap);
  const leave = prog(t, CHART_OUT, 0.5, curves.leave);
  const shown = clamp01((t - ROWS_IN[i]) / 0.25) * (1 - leave);
  if (t < ROWS_IN[i] || leave >= 1) return null;
  const y = ROW_Y[i];
  const thick = row.ours ? 30 : 20;
  const length = value * PX;
  const ink = row.ours ? color.blue : GREY;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: X0,
          top: y - (row.ours ? 92 : 100),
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
      <div
        style={{
          position: "absolute",
          left: X0,
          top: y - thick / 2,
          width: length,
          height: thick,
          background: row.ours ? color.blue : BAR_GREY,
          opacity: shown,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: X0 + length + (row.ours ? 30 : 24),
          top: y - (row.ours ? 86 : 52),
          fontFamily: font.latin,
          fontSize: row.ours ? 150 : 88,
          fontWeight: row.ours ? 600 : 500,
          lineHeight: 1.12,
          letterSpacing: "-0.035em",
          fontVariantNumeric: "tabular-nums",
          color: ink,
          opacity: shown,
          whiteSpace: "nowrap",
        }}
      >
        {value.toFixed(1)}
        <span style={{ fontSize: row.ours ? 76 : 46, letterSpacing: 0, marginLeft: 6 }}>%</span>
      </div>
    </>
  );
};

/** One phone, drawn as a line by the thread. */
const phonePath = (cx: number, bottom: number, w: number, h: number, r: number) => {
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
  const BASE = 884;
  const d = `M0 ${BASE}` + PHONES.map((cx) => phonePath(cx, BASE, 176, 356, 34)).join("") + `H${W}`;
  const drawn = prog(t, CHART_OUT + 0.4, 2.4, curves.glide);

  const open = prog(t, -0.4, 0.9, curves.standard);
  return (
    <AbsoluteFill style={{ clipPath: open < 1 ? `inset(${(S8_THREAD_Y - 6) * (1 - open)}px 0 ${(H - S8_THREAD_Y - 6) * (1 - open)}px 0)` : undefined }}>
      <SkyGround poolX={1300} poolY={520} />

      {/* What is measured */}
      <div style={{ position: "absolute", left: X0, top: 76, opacity: 1 - prog(t, CHART_OUT, 0.5, curves.leave) }}>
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
      <Enter at={3.0} out={SWITCH - 0.1} dist={20} style={{ position: "absolute", left: X0, top: 286 }}>
        <div style={{ fontFamily: font.latin, fontSize: 46, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Mixat test set</div>
      </Enter>
      <Enter at={SWITCH + 0.2} out={CHART_OUT} dist={20} style={{ position: "absolute", left: X0, top: 286 }}>
        <div style={{ fontFamily: font.latin, fontSize: 46, fontWeight: 600, color: color.black, whiteSpace: "nowrap" }}>Casablanca Emirati test set</div>
      </Enter>

      {ROWS.map((row, i) => (
        <Bar key={row.name} row={row} i={i} />
      ))}

      <Label at={5.0} out={CHART_OUT} size={30} color="rgba(0,0,12,0.75)" style={{ position: "absolute", right: 128, top: 300, textAlign: "right" }}>
        Never trained on these tests.
      </Label>

      {/* The people test */}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={d} sw={10} color={color.black} drawn={drawn} />
        {PHONES.map((cx, i) => {
          const at = ALL_THREE + i * 0.5;
          const a = prog(t, at, 0.5, curves.standard);
          const b = prog(t, at + 0.18, 0.5, curves.standard);
          return (
            <g key={cx}>
              {/* A caption, written from the right as Arabic is, and its English under it */}
              <rect x={cx + 52 - 104 * a} y={BASE - 232} width={104 * a} height={12} fill={color.black} />
              <rect x={cx - 52} y={BASE - 196} width={78 * b} height={12} fill={color.blue} />
            </g>
          );
        })}
      </svg>
      <div style={{ position: "absolute", left: X0, top: 300 }}>
        <Headline
          at={PEOPLE_IN}
          size={66}
          color={color.black}
          gap={0.09}
          lineHeight={1.16}
          lines={[["Three", "people", "who", "speak"], ["Emirati", "Arabic", "tried", "it"], ["on", "their", "own", "phones."]]}
        />
      </div>
      <div style={{ position: "absolute", left: X0, top: 600 }}>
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
