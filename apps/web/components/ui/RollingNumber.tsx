// A number whose digits roll like a counter: each digit sits in its own
// masked column and slides to its new value, one column after another.
// On first paint the digits roll up from 0 with CSS alone, so it works
// before the page's scripts have loaded.

import type { CSSProperties } from "react";
import styles from "./RollingNumber.module.css";

export type RollingNumberProps = {
  value: number;
  /** "integer" groups thousands (1,234); "time" shows minutes and seconds (0:42). */
  format?: "integer" | "time" | "decimal";
  /** Roll up from 0 when the number first appears. */
  rollIn?: boolean;
  /** Delay before the first column moves, in ms. */
  delay?: number;
  className?: string;
  /** Read aloud instead of the bare number, for example "138 words". */
  label?: string;
};

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

// Albert Sans has proportional figures only, so each column takes the width
// of the digit it shows (advance widths in em at weight 500, read from the
// font file). The width changes at once; only the strip moves.
const DIGIT_WIDTH = [0.635, 0.314, 0.598, 0.597, 0.654, 0.623, 0.607, 0.557, 0.628, 0.607];

export function formatNumber(value: number, format: RollingNumberProps["format"] = "integer"): string {
  if (format === "time") {
    const whole = Math.max(0, Math.floor(value));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }
  if (format === "decimal") {
    return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

export function RollingNumber({
  value,
  format = "integer",
  rollIn = true,
  delay = 0,
  className,
  label,
}: RollingNumberProps) {
  const text = formatNumber(value, format);
  const chars = text.split("");
  let digitIndex = 0;
  return (
    <span className={[styles.number, rollIn ? styles.rollIn : "", className ?? ""].join(" ").trim()}>
      <span className="sr-only">{label ?? text}</span>
      <span className={styles.digits} aria-hidden="true" dir="ltr">
        {chars.map((ch, i) => {
          // Keyed from the right, so the units column stays put when the
          // number gains a digit.
          const key = `${chars.length - i}`;
          if (!/[0-9]/.test(ch)) {
            return (
              <span key={key} className={styles.sep}>
                {ch}
              </span>
            );
          }
          const order = digitIndex++;
          const style = {
            "--digit": Number(ch),
            "--w": `${DIGIT_WIDTH[Number(ch)]}em`,
            "--roll-delay": `${delay + order * 45}ms`,
          } as CSSProperties;
          return (
            <span key={key} className={styles.column} style={style}>
              <span className={styles.strip}>
                {DIGITS.map((d) => (
                  <span key={d} className={styles.cell}>
                    {d}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
