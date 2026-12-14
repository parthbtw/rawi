"use client";

import type { ReactNode } from "react";
import { MARK_SHAPES, markPaths, OPEN_ANGLE } from "@/design/mark";
import styles from "./Stage.module.css";

/**
 * The stage ground for a projector or laptop: the blue ground, thin grid
 * lines, grain, and wide pale bands that are the Rawi mark blown up until
 * its strokes become bands.
 */
export function StageGround({ children }: { children?: ReactNode }) {
  const shape = MARK_SHAPES.full;
  const [top, bottom] = markPaths(shape, OPEN_ANGLE);
  // A window around the diamond: blown up this far, each stroke of the mark
  // is a band about an eighth of the screen high.
  const viewBox = `${shape.width / 2 - 8} -4.5 16 9`;
  return (
    <div className={styles.ground}>
      <svg className={styles.bands} viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth={1} strokeLinecap="butt" strokeLinejoin="miter" strokeMiterlimit={8}>
          <path d={top} />
          <path d={bottom} />
        </g>
      </svg>
      <span className={styles.grid} aria-hidden="true" />
      <span className={styles.grain} aria-hidden="true" />
      <div className={styles.content}>{children}</div>
    </div>
  );
}

/** A dark panel on the ground that keeps large white captions readable. */
export function StagePanel({ children }: { children: ReactNode }) {
  return <div className={styles.panel}>{children}</div>;
}

type StageLightsProps = {
  /** Phones in the room, as the server reports them. */
  count: number;
  /** Accessible text, such as "12 phones in the room". */
  label: string;
  /** Lights shown at most; the rest are counted in the label. */
  max?: number;
};

/** Each phone that joins appears as a small light. */
export function StageLights({ count, label, max = 60 }: StageLightsProps) {
  const shown = Math.min(count, max);
  return (
    <div className={styles.lights} role="img" aria-label={label}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={styles.light} style={{ animationDelay: `${(i % 12) * 40}ms` }} />
      ))}
    </div>
  );
}

/** A reading language in use in the room; a new one pops in. */
export function LanguageBadge({ children, lang }: { children: ReactNode; lang?: string }) {
  return (
    <span className={styles.badge} lang={lang}>
      {children}
    </span>
  );
}
