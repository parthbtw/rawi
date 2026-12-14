"use client";

import {
  type CSSProperties,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  angleForLoudness,
  MARK_SHAPES,
  markHeight,
  type MarkVariant,
  OPEN_ANGLE,
  SMALL_MARK_BELOW,
} from "@/design/mark";
import { mark as markTokens, num } from "@/design/tokens";
import styles from "./Mark.module.css";

/**
 * open     the diamond stands at 45 degrees (default)
 * folded   a flat line, which is silence
 * enter    opens from flat while it fades and grows in (Welcome arriving)
 * leave    folds flat while it fades and shrinks (Welcome leaving)
 * loading  opens and folds slowly: the loading state, never a spinner
 * meter    follows a voice; drive it with the handle's setLoudness
 */
export type MarkState = "open" | "folded" | "enter" | "leave" | "loading" | "meter";

export type MarkHandle = {
  /** Feeds the RMS loudness (0 to 1) of the latest audio frame. */
  setLoudness: (rms: number) => void;
  /** Sets the angle directly, 0 to 45 degrees. */
  setAngle: (degrees: number) => void;
};

export type MarkProps = {
  /** Width in CSS px. The height follows from the shape. */
  width?: number;
  state?: MarkState;
  /** Forces a shape; by default marks narrower than 32 px use the small one. */
  variant?: MarkVariant;
  /** Accessible name. Ignored when decorative. */
  label?: string;
  /** Hides the mark from assistive technology when text next to it says the same. */
  decorative?: boolean;
  className?: string;
  ref?: Ref<MarkHandle>;
};

export function Mark({
  width = 148,
  state = "open",
  variant,
  label = "Rawi",
  decorative = false,
  className,
  ref,
}: MarkProps) {
  const shapeName: MarkVariant = variant ?? (width < SMALL_MARK_BELOW ? "small" : "full");
  const shape = MARK_SHAPES[shapeName];
  const h = markHeight(shape);
  const a = shape.diamond;
  const cx = shape.width / 2;
  const lv = cx - a;
  const rv = cx + a;
  const svgRef = useRef<SVGSVGElement>(null);
  const [meter] = useState(createMeterEngine);

  useEffect(() => {
    meter.attach(svgRef.current);
    return () => meter.stop();
  }, [meter]);
  useImperativeHandle(ref, () => meter.handle, [meter]);

  const vars = {
    "--mark-k": String(1 / (2 * a)),
    "--mark-eps": String(0.03 / a),
  } as CSSProperties;

  const side = (cls: string, originX: number, x: number) => (
    <rect
      className={cls}
      style={{ transformOrigin: `${originX}px 0px` }}
      x={x}
      y={-0.5}
      width={a}
      height={1}
    />
  );

  return (
    <svg
      ref={svgRef}
      className={[styles.mark, styles[state], className].filter(Boolean).join(" ")}
      style={vars}
      width={width}
      height={Math.round(((width * h) / shape.width) * 100) / 100}
      viewBox={`0 ${-h / 2} ${shape.width} ${h}`}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
      data-state={state}
    >
      <rect x={0} y={-0.5} width={lv + 0.04} height={1} />
      <rect x={rv - 0.04} y={-0.5} width={shape.width - rv + 0.04} height={1} />
      {side(styles.ul, lv, lv)}
      {side(styles.ll, lv, lv)}
      {side(styles.ur, rv, cx)}
      {side(styles.lr, rv, cx)}
    </svg>
  );
}

/** Smooths loudness into the mark's angle with the attack and release tokens. */
function createMeterEngine() {
  let svg: SVGSVGElement | null = null;
  let target = 0;
  let current = 0;
  let frame: number | null = null;
  let last = 0;

  function paint() {
    if (!svg) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      // Content stays, travel goes: keep the mark open and show the voice
      // with opacity instead of moving strokes.
      svg.style.setProperty("--mark-theta", `${OPEN_ANGLE}deg`);
      svg.style.opacity = String(0.35 + (0.65 * current) / OPEN_ANGLE);
    } else {
      svg.style.setProperty("--mark-theta", `${current.toFixed(2)}deg`);
      svg.style.opacity = "";
    }
  }

  function step(now: number) {
    const dt = last ? now - last : 16;
    last = now;
    const tau = num(target > current ? markTokens.meterAttack : markTokens.meterRelease);
    current += (target - current) * (1 - Math.exp(-dt / tau));
    if (Math.abs(target - current) < 0.05) current = target;
    paint();
    if (current !== target) {
      frame = requestAnimationFrame(step);
    } else {
      frame = null;
      last = 0;
    }
  }

  const handle: MarkHandle = {
    setAngle(degrees) {
      target = Math.min(OPEN_ANGLE, Math.max(0, degrees));
      if (frame === null) frame = requestAnimationFrame(step);
    },
    setLoudness(rms) {
      handle.setAngle(
        angleForLoudness(rms, num(markTokens.meterFloor), num(markTokens.meterCeiling)),
      );
    },
  };

  return {
    handle,
    attach(element: SVGSVGElement | null) {
      svg = element;
    },
    stop() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
