// A clean phone with no brand mark, standing in space: it has thickness, a
// rim that catches light, and a soft shadow. The screen inside is always a
// real capture of the live app at 390 by 844 points; nothing is drawn over it.
import React from "react";
import { Img, staticFile } from "remotion";

export const SCREEN_W = 390;
export const SCREEN_H = 844;
const BEZEL = 11;
const BODY_W = SCREEN_W + BEZEL * 2;
const BODY_H = SCREEN_H + BEZEL * 2;
const RADIUS = 58;
const DEPTH = 10;
const LAYERS = 8;
// Under this many degrees of turn the side of the phone is thinner than two pixels.
const SIDE_FROM = 9;

/**
 * A phone at rest is never square on to the camera: it keeps a few degrees of
 * turn, and the turn drifts slowly. `side` is 1 for a phone in the right half
 * of the picture, which faces a little to the left, and -1 for the left half.
 */
export const restTurn = (t: number, side: 1 | -1 = 1, seed = 0): { turnY: number; turnX: number } => ({
  turnY: -side * (4.6 + 1.7 * Math.sin(((t + seed * 3.1) * 2 * Math.PI) / 10.5)),
  turnX: 1.3 + 0.8 * Math.sin(((t + seed * 1.7) * 2 * Math.PI) / 13.5 + 1.0),
});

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
  return (
    // Everything that moves is in a transform. A box placed with left and top is put on whole
    // pixels by the renderer, which shows as small steps in a slow move; a transform is not.
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transform: `translate(${x}px, ${y}px)`, perspective: 2600, opacity }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: BODY_W,
          height: BODY_H,
          transformOrigin: "0 0",
          transform: `scale(${ppp}) rotateY(${turnY}deg) rotateX(${turnX}deg) rotateZ(${lean}deg) translate(${-ox}px, ${-oy}px)`,
          transformStyle: "preserve-3d",
        }}
      >
        {/* Shadow on the ground behind the phone: a wide soft one and a closer one. They are
            pictures drawn once by scripts/shadows.py; blurring them again for every frame
            made the render several times slower. */}
        <Img
          src={staticFile(`kit/phone-shadow-wide-${on}.png`)}
          style={{ position: "absolute", left: -150, top: -90, width: 712, height: 1186, opacity: shadow, transform: "translateZ(-90px)" }}
        />
        <Img
          src={staticFile(`kit/phone-shadow-near-${on}.png`)}
          style={{ position: "absolute", left: -48, top: -30, width: 508, height: 970, opacity: shadow, transform: "translateZ(-24px)" }}
        />
        {/* The side of the phone: stacked layers going back. */}
        {/* Seen nearly straight on they are thinner than a pixel, so they are left out. */}
        {(Math.abs(turnY) > SIDE_FROM || Math.abs(turnX) > SIDE_FROM) && Array.from({ length: LAYERS }, (_, i) => (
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
