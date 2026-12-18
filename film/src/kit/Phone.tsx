// A clean phone with no brand mark, standing in space: it has thickness, a
// rim that catches light, and a soft shadow. The screen inside is always a
// real capture of the live app at 390 by 844 points; nothing is drawn over it.
import React from "react";

export const SCREEN_W = 390;
export const SCREEN_H = 844;
const BEZEL = 11;
const BODY_W = SCREEN_W + BEZEL * 2;
const BODY_H = SCREEN_H + BEZEL * 2;
const RADIUS = 58;
const DEPTH = 10;
const LAYERS = 8;

type Props = {
  /** Where the anchor point of the screen sits in the frame, in px. */
  x: number;
  y: number;
  /** The anchor in points of the screen (0,0 is its top left). Default: the centre. */
  ax?: number;
  ay?: number;
  /** Film pixels per point of the screen. 1 shows the screen at 390 by 844 px. */
  ppp: number;
  /** Turn around the vertical and horizontal axes, and lean in the picture plane, in degrees. */
  turnY?: number;
  turnX?: number;
  lean?: number;
  opacity?: number;
  /** "light" on pale grounds, "dark" on dark grounds: only the shadow and rim change. */
  on?: "light" | "dark";
  /** Strength of the shadow, 0 to 1. */
  shadow?: number;
  children: React.ReactNode;
};

export const Phone: React.FC<Props> = ({
  x,
  y,
  ax = SCREEN_W / 2,
  ay = SCREEN_H / 2,
  ppp,
  turnY = 0,
  turnX = 0,
  lean = 0,
  opacity = 1,
  on = "light",
  shadow = 1,
  children,
}) => {
  // Everything inside is laid out in points and scaled once.
  const ox = BEZEL + ax;
  const oy = BEZEL + ay;
  const edge =
    on === "light"
      ? "linear-gradient(100deg, #2A2C35 0%, #6A6E7C 18%, #1B1C22 48%, #585C69 82%, #25262D 100%)"
      : "linear-gradient(100deg, #23252D 0%, #7B8090 18%, #15161B 48%, #646978 82%, #1E2026 100%)";
  const shade = on === "light" ? "rgba(0,26,92," : "rgba(0,0,0,";
  return (
    <div style={{ position: "absolute", left: x, top: y, width: 0, height: 0, perspective: 2600, opacity }}>
      <div
        style={{
          position: "absolute",
          left: -ox,
          top: -oy,
          width: BODY_W,
          height: BODY_H,
          transformOrigin: `${ox}px ${oy}px`,
          transform: `scale(${ppp}) rotateY(${turnY}deg) rotateX(${turnX}deg) rotateZ(${lean}deg)`,
          transformStyle: "preserve-3d",
        }}
      >
        {/* Shadow on the ground behind the phone: a wide soft one and a closer one. */}
        <div
          style={{
            position: "absolute",
            left: 10,
            right: 10,
            top: 70,
            bottom: -70,
            borderRadius: RADIUS,
            background: `${shade}${0.42 * shadow})`,
            filter: "blur(52px)",
            transform: "translateZ(-90px)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 4,
            right: 4,
            top: 22,
            bottom: -22,
            borderRadius: RADIUS,
            background: `${shade}${0.34 * shadow})`,
            filter: "blur(16px)",
            transform: "translateZ(-24px)",
          }}
        />
        {/* The side of the phone: stacked layers going back. */}
        {Array.from({ length: LAYERS }, (_, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: RADIUS,
              background: edge,
              transform: `translateZ(${-((i + 1) * DEPTH) / LAYERS}px)`,
            }}
          />
        ))}
        {/* The face */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: RADIUS,
            background: "#07070A",
            boxShadow: `inset 0 0 0 1.2px ${on === "light" ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.30)"}, inset 0 0 0 3px #101015`,
          }}
        />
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
            left: BODY_W / 2 - 5.5,
            top: BEZEL + 15,
            width: 11,
            height: 11,
            borderRadius: 6,
            background: "#040406",
            boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.07)",
          }}
        />
      </div>
    </div>
  );
};

/** Left edge of the phone body in the frame when it faces the camera. */
export const phoneLeft = (x: number, ppp: number, ax = SCREEN_W / 2) => x - (ax + BEZEL) * ppp;
/** Frame y of a point of the screen when the phone faces the camera. */
export const phoneY = (y: number, ppp: number, ay: number, pointY: number) => y + (pointY - ay) * ppp;
