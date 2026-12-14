"use client";

import type { CSSProperties, ReactNode } from "react";
import styles from "./StampPress.module.css";

type StampPressProps = {
  children: ReactNode;
  /**
   * Presses the stamp in: it comes down large and turned, lands a little
   * squashed and settles. Leave false to show it already pressed. Change the
   * element's key to press it again.
   */
  play?: boolean;
  /** Resting angle in degrees, such as -4 for a stamp set a little crooked. */
  angle?: number;
  /** Wait in ms before pressing, for several stamps in turn. */
  delay?: number;
  /** Runs once the stamp has landed. */
  onPressed?: () => void;
  className?: string;
};

/**
 * A passport stamp pressing in with a small turn. Wraps anything, such as a
 * word's tile. With reduced motion the stamp only fades in, already in place.
 */
export function StampPress({ children, play = false, angle = 0, delay = 0, onPressed, className }: StampPressProps) {
  const style = { "--stamp-angle": `${angle}deg`, animationDelay: delay ? `${delay}ms` : undefined } as CSSProperties;
  return (
    <span
      className={[styles.stamp, play ? styles.play : "", className ?? ""].join(" ").trim()}
      style={style}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) onPressed?.();
      }}
    >
      {children}
    </span>
  );
}
