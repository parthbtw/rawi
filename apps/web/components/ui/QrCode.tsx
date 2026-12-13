"use client";

import type { CSSProperties } from "react";
import styles from "./QrCode.module.css";

/** A QR code as rows of modules, such as makeQrCode() gives. */
export type QrMatrix = { size: number; modules: boolean[][] };

type QrCodeProps = {
  code: QrMatrix;
  /** Accessible name, such as "QR code for this Voice card". */
  label: string;
  /** Width in px. */
  width?: number;
  /** Draws itself corner to corner, as when a card is published. */
  draw?: boolean;
  /** Quiet zone in modules; the standard asks for 4. */
  quiet?: number;
};

/**
 * Draws a QR code in navy on white. With draw on, the modules appear in a
 * sweep from one corner to the other; with reduced motion it simply fades in.
 */
export function QrCode({ code, label, width = 200, draw = false, quiet = 4 }: QrCodeProps) {
  const { size, modules } = code;
  const full = size + quiet * 2;
  // One path per diagonal, so the code can sweep in from a corner.
  const diagonals: string[] = Array.from({ length: draw ? size * 2 - 1 : 1 }, () => "");
  modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (!dark) return;
      const index = draw ? x + y : 0;
      diagonals[index] += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    });
  });
  return (
    <svg
      className={[styles.qr, draw ? styles.draw : ""].join(" ")}
      viewBox={`0 0 ${full} ${full}`}
      width={width}
      height={width}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={full} height={full} fill="#ffffff" />
      {diagonals.map((d, i) =>
        d ? (
          <path
            key={i}
            d={d}
            className={styles.modules}
            style={draw ? ({ "--qr-delay": `calc(var(--duration-qr-draw) * ${(i / (size * 2)).toFixed(3)})` } as CSSProperties) : undefined}
          />
        ) : null,
      )}
    </svg>
  );
}
