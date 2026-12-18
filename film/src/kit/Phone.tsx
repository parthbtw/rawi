// A clean phone frame with no brand mark. The screen inside is always a real
// capture of the live app at 390 by 844 points; nothing is drawn over it.
import React from "react";

export const SCREEN_W = 390;
export const SCREEN_H = 844;
const BEZEL = 11;
const BODY_W = SCREEN_W + BEZEL * 2;
const BODY_H = SCREEN_H + BEZEL * 2;
export const PHONE_ASPECT = BODY_W / BODY_H;

type Props = {
  /** Centre of the phone in the frame, in px. */
  x: number;
  y: number;
  /** Height of the whole phone in px. */
  height: number;
  /** Turn around the vertical and horizontal axes, in degrees. */
  turnY?: number;
  turnX?: number;
  /** Lean in the plane of the picture, in degrees. */
  lean?: number;
  opacity?: number;
  /** "light" on pale grounds, "dark" on dark grounds: only the shadow and rim change. */
  on?: "light" | "dark";
  /** How much of the body is shown, 0 to 1; the screen stays. Used when the thread draws the phone. */
  body?: number;
  children: React.ReactNode;
};

export const Phone: React.FC<Props> = ({
  x,
  y,
  height,
  turnY = 0,
  turnX = 0,
  lean = 0,
  opacity = 1,
  on = "light",
  body = 1,
  children,
}) => {
  const s = height / BODY_H;
  const shadow =
    on === "light"
      ? "0 60px 90px -30px rgba(0,22,80,0.38), 0 18px 36px -18px rgba(0,22,80,0.30)"
      : "0 60px 120px -30px rgba(0,0,0,0.75), 0 18px 36px -18px rgba(0,0,0,0.6)";
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: 0,
        height: 0,
        perspective: 2600,
        opacity,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: (-BODY_W * s) / 2,
          top: (-BODY_H * s) / 2,
          width: BODY_W * s,
          height: BODY_H * s,
          transform: `rotateY(${turnY}deg) rotateX(${turnX}deg) rotateZ(${lean}deg)`,
          transformStyle: "preserve-3d",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: BODY_W,
            height: BODY_H,
            transform: `scale(${s})`,
            transformOrigin: "0 0",
          }}
        >
          {/* Body */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: 58,
              background: "#08080B",
              boxShadow: `${shadow}, inset 0 0 0 1.5px ${on === "light" ? "#2B2D36" : "#3A3D4A"}, inset 0 0 0 3px #0E0E12`,
              opacity: body,
            }}
          />
          {/* Screen */}
          <div
            style={{
              position: "absolute",
              left: BEZEL,
              top: BEZEL,
              width: SCREEN_W,
              height: SCREEN_H,
              borderRadius: 47,
              overflow: "hidden",
              background: "#000",
            }}
          >
            {children}
          </div>
          {/* A small plain camera cut-out. */}
          <div
            style={{
              position: "absolute",
              left: BODY_W / 2 - 6,
              top: BEZEL + 14,
              width: 12,
              height: 12,
              borderRadius: 6,
              background: "#050507",
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
              opacity: body,
            }}
          />
        </div>
      </div>
    </div>
  );
};
