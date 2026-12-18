// Scene 10, 3:24 to 3:42. What it is for, in three lines. The Welcome ground
// again, and the stitch opening once for each line.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, curves, prog, useT } from "../kit/core";
import { WelcomeGround } from "../kit/Ground";
import { Stitch } from "../kit/Thread";
import { Headline } from "../kit/Type";
import { color } from "../kit/tokens";

export const S10_THREAD_Y = 318;
export const S10_SW = 10;

const LINES: Array<{ at: number; words: string[]; last: string }> = [
  // Each stitch opens 0.3 s after its "at": on the beat at 3:24.5, 3:30.0 and 3:36.0.
  { at: 0.2, words: ["The", "storyteller", "is"], last: "heard." },
  { at: 5.7, words: ["The", "stall", "is"], last: "understood." },
  { at: 11.7, words: ["The", "visitor"], last: "belongs." },
];

export const Scene10: React.FC = () => {
  const t = useT();
  // The stitch opens with each line and folds before the next.
  let angle = 0;
  for (const line of LINES) {
    const open = prog(t, line.at + 0.3, 0.72, curves.markOpen);
    const fold = prog(t, line.at + 5.0, 0.32, curves.leave);
    angle = Math.max(angle, 45 * open * (1 - fold));
  }
  return (
    <AbsoluteFill style={{ opacity: prog(t, -0.5, 0.6, curves.linear) }}>
      <AbsoluteFill>
        <WelcomeGround k={0.8} glide={-20 * t} />
      </AbsoluteFill>
      {LINES.map((line) => (
        <div key={line.at} style={{ position: "absolute", left: 0, width: W, top: 452, display: "flex", justifyContent: "center" }}>
          <Headline
            at={line.at + 0.3}
            out={line.at + 5.0}
            size={128}
            color={color.black}
            accent={color.blue}
            lines={[[...line.words, { w: line.last, accent: true }]]}
          />
        </div>
      ))}
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <Stitch cx={W / 2} cy={S10_THREAD_Y} sw={S10_SW} angle={angle} armL={W} armR={W} color={color.black} />
      </svg>
    </AbsoluteFill>
  );
};
