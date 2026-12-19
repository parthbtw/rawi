// Scene 11, 3:42 to 4:00. The end. The ground falls away to black, the
// stitch opens once more on the next bar line, a part of the end card lands
// on every beat after it, and the address stays long enough to scan while the
// camera moves in on the code very slowly.
// The last second is the flat thread alone, in silence.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, clamp01, curves, lerp, mix, prog, useT } from "../kit/core";
import { BlackGround, WelcomeGround } from "../kit/Ground";
import { Stitch } from "../kit/Thread";
import { Enter } from "../kit/Type";
import { color, font } from "../kit/tokens";
import { S10_END_GLIDE, S10_SW, S10_THREAD_Y } from "./Scene10";
import qr from "../data/qr-site.json";

const RAWI_AR = "\u0631\u0627\u0648\u064a";
const MARK_X = 520;
const MARK_Y = 300;
const MARK_SW = 16;
// The mark opens at 3:44, as soon as the ground is gone and the thread has reached its place.
const OPEN_AT = 2.0;
// One part of the end card starts on each beat after it, and has landed on the next.
const NAME_AT = OPEN_AT + 0.5;
const TAGLINE_AT = OPEN_AT + 1.0;
const CODE_AT = OPEN_AT + 1.5;
const ADDRESS_AT = OPEN_AT + 2.0;
const CREDITS_AT = OPEN_AT + 2.5;
// The code and the address leave at 3:57.6, so the fold is heard before the last silence.
const QR_OUT = 15.6;
const CODE_X = 1400;
const CODE_Y = 470;
/** The point the slow push moves in on: the middle of the mark, the name and the address. */
const PUSH_X = MARK_X;
const PUSH_Y = 540;

/** The code that opens the live app. Dark squares on a white plate, with the quiet edge a scanner needs. */
const Code: React.FC<{ cx: number; cy: number; module: number }> = ({ cx, cy, module }) => {
  const n = qr.size;
  const side = n * module;
  const pad = 4 * module;
  let d = "";
  qr.rows.forEach((row, r) => {
    for (let c = 0; c < n; c++) if (row[c] === "1") d += `M${c * module} ${r * module}h${module}v${module}h-${module}z`;
  });
  return (
    <div style={{ position: "absolute", left: cx - side / 2 - pad, top: cy - side / 2 - pad, width: side + 2 * pad, height: side + 2 * pad, background: color.white, borderRadius: 28 }}>
      <svg width={side} height={side} viewBox={`0 0 ${side} ${side}`} style={{ position: "absolute", left: pad, top: pad }} shapeRendering="crispEdges">
        <path d={d} fill={color.black} />
      </svg>
    </div>
  );
};

export const Scene11: React.FC = () => {
  const t = useT();
  // The ground falls away.
  const fall = prog(t, 0.0, 1.1, curves.glide);
  // The thread travels to where the end card needs it and turns white on black.
  const move = prog(t, 0.5, 1.5, curves.glide);
  const y = lerp(S10_THREAD_Y, MARK_Y, move);
  const cx = lerp(W / 2, MARK_X, move);
  const sw = lerp(S10_SW, MARK_SW, prog(t, OPEN_AT, 0.72, curves.markOpen));
  const ink = mix(color.black, color.white, prog(t, 0.15, 0.5, curves.linear));
  // It opens once more, holds while the address is read, and folds flat at the end.
  const open = prog(t, OPEN_AT, 0.72, curves.markOpen);
  const fold = prog(t, QR_OUT, 0.32, curves.leave);
  const angle = 45 * open * (1 - fold);
  const armIn = prog(t, OPEN_AT, 0.95, curves.standard);
  const armOut = prog(t, QR_OUT, 0.5, curves.standard);
  const arm = lerp(lerp(W * 1.2, 5 * sw, armIn), W * 1.6, armOut);
  const textOut = QR_OUT;
  // While the card is read, the camera keeps moving in on the name, 3 percent in 11.6 s, so the
  // picture is never dead still. The code and its line stay still and pixel sharp, so that it scans
  // as well at the end as when it arrived.
  const push = 1 + 0.03 * prog(t, OPEN_AT + 2.0, QR_OUT - OPEN_AT - 2.0, curves.linear);

  return (
    <AbsoluteFill>
      <BlackGround />
      {fall < 1 && (
        <AbsoluteFill style={{ transform: `translateY(${fall * (H + 40)}px)` }}>
          <WelcomeGround k={0.8} glide={S10_END_GLIDE - 20 * t} />
        </AbsoluteFill>
      )}
      <AbsoluteFill style={push > 1 ? { transform: `scale(${push})`, transformOrigin: `${PUSH_X}px ${PUSH_Y}px` } : undefined}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
          <Stitch cx={cx} cy={y} sw={sw} angle={angle} armL={arm} armR={arm} color={ink} />
        </svg>

        <Enter at={NAME_AT} out={textOut} dist={44} blur={12} style={{ position: "absolute", left: MARK_X - 400, width: 800, top: 436, textAlign: "center", whiteSpace: "nowrap" }}>
          <span style={{ fontFamily: font.latin, fontSize: 132, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1, color: color.white }}>Rawi</span>
          <span dir="rtl" lang="ar" style={{ fontFamily: font.arabic, fontSize: 132, fontWeight: 500, lineHeight: 1.1, color: color.white, marginLeft: 56 }}>
            {RAWI_AR}
          </span>
        </Enter>
        <Enter at={TAGLINE_AT} out={textOut} dist={30} style={{ position: "absolute", left: MARK_X - 400, width: 800, top: 624, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 46, fontWeight: 500, color: color.cyan }}>{"Al Dhafra\u2019s voices, understood."}</div>
        </Enter>
        <Enter at={ADDRESS_AT} out={textOut} dist={30} style={{ position: "absolute", left: MARK_X - 400, width: 800, top: 730, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 52, fontWeight: 600, letterSpacing: "-0.01em", color: color.white }}>rawi-captions.vercel.app</div>
        </Enter>
        <Enter at={CREDITS_AT} out={textOut} dist={20} style={{ position: "absolute", left: MARK_X - 400, width: 800, top: 812, textAlign: "center" }}>
          <div style={{ fontFamily: font.latin, fontSize: 34, fontWeight: 500, color: "rgba(255,255,255,0.88)" }}>By Parth Kotak</div>
        </Enter>
        <Enter at={CREDITS_AT} out={textOut} dist={20} blur={5} style={{ position: "absolute", left: 96, bottom: 62 }}>
          <div style={{ fontFamily: font.latin, fontSize: 27, fontWeight: 500, lineHeight: 1.42, color: "rgba(255,255,255,0.8)" }}>
            <div>TATWEER Hackathon, Track 2: Community</div>
            <div>Speech: Mixat dataset by Maryam Khalifa Al Ali and Hanan Aldarmaki, CC BY-NC-SA 4.0</div>
            <div>Music and sounds: original, made for this film</div>
          </div>
        </Enter>
      </AbsoluteFill>

      {/* The code: in by 3:46, until 3:57.6 */}
      <div style={{ position: "absolute", inset: 0, opacity: clamp01((t - CODE_AT) / 0.5) * (1 - prog(t, QR_OUT, 0.4, curves.leave)) }}>
        <Code cx={CODE_X} cy={CODE_Y} module={16} />
        <div style={{ position: "absolute", left: CODE_X - 300, width: 600, top: 812, textAlign: "center", fontFamily: font.latin, fontSize: 34, fontWeight: 500, color: "rgba(255,255,255,0.88)" }}>
          Scan to open the live app
        </div>
      </div>
    </AbsoluteFill>
  );
};
