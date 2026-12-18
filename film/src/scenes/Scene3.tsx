// Scene 3, 0:26 to 0:36. The reveal. The pieces have been pulled into one
// thread; the Welcome ground opens from it, the mark opens, and the name
// arrives. The headline is the one on the app's Welcome screen.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, arrive, clamp01, curves, lerp, mix, prog, useT } from "../kit/core";
import { WelcomeGround } from "../kit/Ground";
import { Stitch } from "../kit/Thread";
import { Headline } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { S3_GATHER_SW, S3_GATHER_Y } from "./Scene2";
import { S4_THREAD_SW, S4_THREAD_Y } from "./Scene4";

const RAWI_AR = "\u0631\u0627\u0648\u064a";
const MARK_SW = 24;

const Word: React.FC<{ at: number; out: number; children: React.ReactNode; style?: React.CSSProperties; from?: "below" | "right" }> = ({
  at,
  out,
  children,
  style,
  from = "below",
}) => {
  const t = useT();
  const a = arrive(t, at, 0.9);
  const leave = prog(t, out, 0.4, curves.leave);
  const move =
    from === "below"
      ? `translateY(${Math.round(a.move * 54 - leave * 30)}px)`
      : `translate(${a.move * 70}px, ${Math.round(-leave * 30)}px)`;
  return (
    <div
      style={{
        position: "absolute",
        opacity: a.o * (1 - leave),
        transform: move,
        filter: !a.done || leave > 0 ? `blur(${a.soft * 12 + leave * 8}px)` : undefined,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const Scene3: React.FC = () => {
  const t = useT();
  const OUT = 9.15;
  const TEXT_OUT = 8.95;

  // The ground opens from the thread, up and down.
  const open = prog(t, 0.7, 0.95, curves.standard);
  // At the end the camera tilts up into the pale sky.
  const tilt = prog(t, OUT, 1.0, curves.glide);

  // The thread: gathered, then the stitch opens and the ends draw in until it is the mark.
  const toMark = prog(t, 1.0, 0.72, curves.markOpen);
  const fold = prog(t, OUT - 0.3, 0.32, curves.leave);
  // While it is held the diamond breathes a little, as the app's mark does.
  const breath = t > 1.9 && t < 8.7 ? 2.4 * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t - 1.9)) / 3.4)) : 0;
  const angle = (45 - breath) * toMark * (1 - fold);
  const armIn = prog(t, 1.0, 0.95, curves.standard);
  const armOut = prog(t, OUT, 0.4, curves.standard);
  const glide = prog(t, OUT, 0.4, curves.glide);
  const swOpen = lerp(S3_GATHER_SW, MARK_SW, prog(t, 1.0, 0.72, curves.markOpen));
  const sw = lerp(swOpen, S4_THREAD_SW, glide);
  const y = lerp(S3_GATHER_Y, S4_THREAD_Y, glide);
  const arm = lerp(lerp(W, 5 * sw, armIn), W, armOut);
  const ink = mix(color.white, color.black, prog(t, 0.72, 0.16, curves.linear));

  const yTop = S3_GATHER_Y * (1 - open);
  const yBottom = (H - S3_GATHER_Y) * (1 - open);

  if (t < 0.66) return null;

  // The ground drifts slowly towards us while the name is read. The mark and
  // the name stay where they are, sharp. Back at 1 for the hand-over.
  const push = lerp(0, 1, clamp01((t - 1.0) / 7.85)) * (1 - prog(t, OUT - 0.3, 0.7, curves.standard));
  const camBack = 1 + 0.03 * push;

  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ clipPath: open < 1 ? `inset(${yTop}px 0px ${yBottom}px 0px)` : undefined }}>
        <AbsoluteFill style={{ transform: `scale(${camBack})`, transformOrigin: `${W / 2}px ${H / 2}px` }}>
          <WelcomeGround k={0.8} drift={tilt * 640} />
        </AbsoluteFill>
      </AbsoluteFill>
      <AbsoluteFill>

      {/* The name */}
      <Word at={2.0} out={TEXT_OUT} style={{ right: W / 2 + 56, top: 372 }}>
        <span style={{ fontFamily: font.latin, fontSize: 168, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1, color: color.black }}>
          Rawi
        </span>
      </Word>
      <Word at={2.18} out={TEXT_OUT} from="right" style={{ left: W / 2 + 56, top: 336 }}>
        <span dir="rtl" lang="ar" style={{ fontFamily: font.arabic, fontSize: 168, fontWeight: 500, lineHeight: 1.5, color: color.black }}>
          {RAWI_AR}
        </span>
      </Word>
      <div style={{ position: "absolute", left: 0, width: W, top: 640, display: "flex", justifyContent: "center", opacity: 1 - prog(t, TEXT_OUT, 0.4, curves.leave) }}>
        <Headline at={4.0} size={60} color={color.blue} lines={[["The", "storyteller."]]} />
      </div>

      {/* The line from the app's Welcome screen */}
      <div style={{ position: "absolute", left: 0, width: W, top: 790, display: "flex", justifyContent: "center", opacity: 1 - prog(t, TEXT_OUT, 0.4, curves.leave), transform: `translateY(${tilt * 640}px)` }}>
        <Headline
          at={6.0}
          size={78}
          color={color.white}
          gap={0.14}
          style={{ textTransform: "uppercase", letterSpacing: "-0.012em" }}
          lines={[["Al", "Dhafra\u2019s", "voices,", "understood."]]}
        />
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <Stitch cx={W / 2} cy={y} sw={sw} angle={angle} armL={arm} armR={arm} color={ink} />
      </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
