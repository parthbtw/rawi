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
 * Film grain. It lies over a gradient in soft light, and jumps to a new place
 * 30 times a second so it lives like grain on film.
 */
export const Grain: React.FC<{ kind?: "light" | "dark" | "fold"; strength?: number; still?: boolean }> = ({
  kind = "dark",
  strength = 1,
  still = false,
}) => {
  const t = useT();
  const step = still ? 0 : Math.floor(t * 30);
  const size = grain.tile;
  const x = Math.round(rand(step * 2 + 1) * size);
  const y = Math.round(rand(step * 2 + 2) * size);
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

/** Calm pale sky: white falling to the app's sky colour. */
export const SkyGround: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: gradient.sky }}>
    {children}
    <Grain kind="light" strength={1.4} />
  </AbsoluteFill>
);

/** The very fine hairline grid that lies on the fold of the Welcome ground. */
const FineGrid: React.FC<{ k: number }> = ({ k }) => {
  const cell = 6.6667 * k;
  const line = "rgba(0,0,12,0.3)";
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `linear-gradient(${line} 0, ${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 0, ${line} 1px, transparent 1px)`,
        backgroundSize: `${cell}px ${cell}px`,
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
export const WelcomeGround: React.FC<{ k?: number; drift?: number }> = ({ k = 1.15, drift = 0 }) => (
  <AbsoluteFill style={{ background: color.black, overflow: "hidden" }}>
    <AbsoluteFill style={{ backgroundImage: welcomeGradient(k), transform: `translateY(${drift}px) scale(1.04)` }} />
    <AbsoluteFill
      style={{
        backgroundImage: gradient.welcomeStreaks,
        WebkitMaskImage: `linear-gradient(to top, rgba(0,0,0,0) 0px, rgba(0,0,0,0) ${350 * k}px, rgba(0,0,0,0.35) ${390 * k}px, rgba(0,0,0,0.75) ${450 * k}px, #000 ${500 * k}px, #000 ${580 * k}px, rgba(0,0,0,0.5) ${640 * k}px, rgba(0,0,0,0) ${720 * k}px)`,
        maskImage: `linear-gradient(to top, rgba(0,0,0,0) 0px, rgba(0,0,0,0) ${350 * k}px, rgba(0,0,0,0.35) ${390 * k}px, rgba(0,0,0,0.75) ${450 * k}px, #000 ${500 * k}px, #000 ${580 * k}px, rgba(0,0,0,0.5) ${640 * k}px, rgba(0,0,0,0) ${720 * k}px)`,
        transform: `translateY(${drift}px)`,
      }}
    />
    <FineGrid k={k} />
    <Grain kind="fold" />
  </AbsoluteFill>
);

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
