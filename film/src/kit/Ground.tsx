// The film's grounds. Each one is a ground the app already has: the Welcome
// gradient, the stage ground, the card blues, pure black and the pale sky.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, rand, useT } from "./core";
import { color, gradient, grain, welcomeGradient } from "./tokens";

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

// The app's grain tile (apps/web/design/css.ts): fractal noise in an SVG.
const grainTile = (size: number) =>
  svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>` +
      `<filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${grain.frequency}' numOctaves='2' stitchTiles='stitch'/>` +
      `<feColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.6 -0.3'/></filter>` +
      `<rect width='100%' height='100%' filter='url(#g)'/></svg>`,
  );

// The Welcome grain: grey specks around middle grey.
const grainTileFold = (size: number) =>
  svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>` +
      `<filter id='g' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='${grain.frequency}' numOctaves='2' stitchTiles='stitch'/>` +
      `<feColorMatrix values='1.8 0 0 0 -0.4 1.8 0 0 0 -0.4 1.8 0 0 0 -0.4 0 0 0 0 1'/></filter>` +
      `<rect width='100%' height='100%' filter='url(#g)'/></svg>`,
  );

/**
 * Film grain. On dark and middle tones it lies over the gradient in soft
 * light, as in the app. Soft light does almost nothing near white, so on the
 * pale grounds the same noise is laid on with multiply, strong enough to be
 * seen after the video is encoded. It jumps to a new place on every frame
 * so it lives like grain on film.
 */
export const Grain: React.FC<{ kind?: "light" | "dark" | "fold" | "pale"; strength?: number; still?: boolean }> = ({
  kind = "dark",
  strength = 1,
  still = false,
}) => {
  const t = useT();
  const step = still ? 0 : Math.floor(t * 60 + 0.001);
  const size = grain.tile;
  const x = Math.round(rand(step * 2 + 1) * size);
  const y = Math.round(rand(step * 2 + 2) * size);
  if (kind === "pale") {
    return (
      <AbsoluteFill
        style={{
          backgroundImage: grainTileFold(size),
          backgroundSize: `${size}px ${size}px`,
          backgroundPosition: `${x}px ${y}px`,
          mixBlendMode: "multiply",
          opacity: 0.075 * strength,
          pointerEvents: "none",
        }}
      />
    );
  }
  const opacity =
    (kind === "light" ? grain.opacityLight : kind === "fold" ? grain.opacityFold : grain.opacityDark) * strength;
  return (
    <AbsoluteFill
      style={{
        backgroundImage: kind === "fold" ? grainTileFold(size) : grainTile(size),
        backgroundSize: `${size}px ${size}px`,
        backgroundPosition: `${x}px ${y}px`,
        mixBlendMode: "soft-light",
        opacity,
        pointerEvents: "none",
      }}
    />
  );
};

export const BlackGround: React.FC = () => <AbsoluteFill style={{ background: color.black }} />;

type SkyProps = {
  /** Loudness of the voice, 0 to 1: the pool of light behind the phone brightens with it, as the app's Backdrop does. */
  level?: number;
  /** Where the voice pool sits, in px. */
  poolX?: number;
  poolY?: number;
  children?: React.ReactNode;
};

/**
 * Calm pale sky: the app's sky colour and white, with large soft pools of
 * light that drift slowly, so the ground is never flat and never still.
 */
export const SkyGround: React.FC<SkyProps> = ({ level = 0, poolX = W * 0.7, poolY = H * 0.48, children }) => {
  const t = useT();
  const a = t * 0.11;
  const pool = (cx: number, cy: number, rx: number, ry: number, rgba: string) =>
    `radial-gradient(${rx}px ${ry}px at ${cx}px ${cy}px, ${rgba} 0%, rgba(255,255,255,0) 100%)`;
  const pools = [
    // White light, upper left, drifting.
    pool(420 + Math.sin(a) * 120, 260 + Math.cos(a * 0.8) * 60, 980, 620, "rgba(255,255,255,0.95)"),
    // A cooler shade low on the right: the far end of the room.
    pool(1500 + Math.cos(a * 0.7) * 140, 1010 + Math.sin(a * 0.9) * 50, 1100, 520, "rgba(170,205,240,0.55)"),
    // A second shade, low left.
    pool(180 + Math.sin(a * 0.6 + 1.3) * 100, 1120, 900, 460, "rgba(186,214,243,0.5)"),
  ];
  return (
    <AbsoluteFill style={{ background: color.sky }}>
      <AbsoluteFill style={{ backgroundImage: `${pools.join(", ")}, linear-gradient(180deg, #F7FBFF 0%, ${color.sky} 55%, #D6E8F9 100%)` }} />
      {/* The voice: the app's own glow colour, brighter and a little larger with loudness. */}
      <AbsoluteFill
        style={{
          backgroundImage: pool(poolX, poolY, 760, 620, "rgba(255,255,255,1)"),
          opacity: 0.35 + level * 0.65,
          transform: `scale(${0.94 + level * 0.14})`,
          transformOrigin: `${poolX}px ${poolY}px`,
        }}
      />
      {children}
      <Grain kind="pale" />
    </AbsoluteFill>
  );
};

/** The very fine hairline grid that lies on the fold of the Welcome ground. */
const FineGrid: React.FC<{ k: number; drift?: number }> = ({ k, drift = 0 }) => {
  const cell = 6.6667 * k;
  const line = "rgba(0,0,12,0.3)";
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `linear-gradient(${line} 0, ${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 0, ${line} 1px, transparent 1px)`,
        backgroundSize: `${cell}px ${cell}px`,
        transform: `translateY(${drift}px)`,
        WebkitMaskImage: `linear-gradient(to top, #000 0px, #000 ${300 * k}px, rgba(0,0,0,0.75) ${360 * k}px, rgba(0,0,0,0.25) ${440 * k}px, rgba(0,0,0,0) ${520 * k}px)`,
        maskImage: `linear-gradient(to top, #000 0px, #000 ${300 * k}px, rgba(0,0,0,0.75) ${360 * k}px, rgba(0,0,0,0.25) ${440 * k}px, rgba(0,0,0,0) ${520 * k}px)`,
      }}
    />
  );
};

/**
 * The Welcome ground: pale cyan top, the violet fold, navy to black below,
 * with its light streaks, its fine grid and its grain.
 */
export const WelcomeGround: React.FC<{ k?: number; drift?: number; glide?: number }> = ({ k = 1.15, drift = 0, glide = 0 }) => {
  const streakMask = `linear-gradient(to top, rgba(0,0,0,0) 0px, rgba(0,0,0,0) ${350 * k}px, rgba(0,0,0,0.35) ${390 * k}px, rgba(0,0,0,0.75) ${450 * k}px, #000 ${500 * k}px, #000 ${580 * k}px, rgba(0,0,0,0.5) ${640 * k}px, rgba(0,0,0,0) ${720 * k}px)`;
  // Above the ground lies its own mirror picture, fading into the sky colour,
  // so that a camera that tilts up never finds an edge.
  const above = "linear-gradient(to bottom, #000 0px, rgba(0,0,0,0.6) 160px, rgba(0,0,0,0) 420px)";
  return (
    <AbsoluteFill style={{ background: "#BDF0F4", overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `translateY(${drift}px) scale(1.04)`, transformOrigin: "50% 100%" }}>
        <AbsoluteFill style={{ backgroundImage: welcomeGradient(k) }} />
        {drift > 0 && (
          <div
            style={{
              position: "absolute",
              left: 0,
              // Three pixels of overlap, so no hairline of the base colour shows at the join.
              top: -H + 3,
              width: W,
              height: H,
              backgroundImage: welcomeGradient(k),
              transform: "scaleY(-1)",
              WebkitMaskImage: above,
              maskImage: above,
            }}
          />
        )}
      </AbsoluteFill>
      {/* The light streaks on the fold glide slowly sideways, like light over cloth. */}
      <div
        style={{
          position: "absolute",
          left: -480,
          top: 0,
          width: W + 960,
          height: H,
          backgroundImage: gradient.welcomeStreaks,
          WebkitMaskImage: streakMask,
          maskImage: streakMask,
          transform: `translate(${glide}px, ${drift}px)`,
        }}
      />
      <FineGrid k={k} drift={drift} />
      <Grain kind="fold" />
    </AbsoluteFill>
  );
};

/**
 * The stage ground (docs/design/logo/rawi-ground.svg): blue to lilac, wide
 * bands made from the mark, and a white grid line every 48 px.
 */
export const StageGround: React.FC<{ bands?: number; gridOpacity?: number }> = ({ bands = 0.42, gridOpacity = 1 }) => (
  <AbsoluteFill>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="210" y1="-210" x2="1710" y2="1290">
          <stop offset="0" stopColor={color.groundBlue} />
          <stop offset="1" stopColor={color.groundLilac} />
        </linearGradient>
        <pattern id="sgrid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M0 0.5H48M0.5 0V48" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#sg)" />
      <svg viewBox="1 -4.5 16 9" width={W} height={H} preserveAspectRatio="xMidYMid slice">
        <g
          opacity={bands}
          fill="none"
          stroke={color.groundBand}
          strokeWidth="1"
          strokeLinecap="butt"
          strokeLinejoin="miter"
          strokeMiterlimit="8"
        >
          <path d="M0 0H5L9 -4L13 0H18" />
          <path d="M4.5 0H5L9 4L13 0H13.5" />
        </g>
      </svg>
      <rect width={W} height={H} fill="url(#sgrid)" opacity={gridOpacity} />
    </svg>
    <Grain kind="dark" />
  </AbsoluteFill>
);

/** The tall Voice card's blues, as a ground. */
export const CardGround: React.FC = () => (
  <AbsoluteFill style={{ backgroundImage: gradient.card }}>
    <Grain kind="dark" />
  </AbsoluteFill>
);
