"use client";

import { type CSSProperties, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import styles from "./Segmented.module.css";

export type SegmentedOption = {
  value: string;
  label: string;
  /** Language of the label, so each language names itself in its own script. */
  lang?: string;
};

type SegmentedProps = {
  /** Accessible name of the group, such as "App language". */
  label: string;
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  tone?: "onLight" | "onDark";
};

/**
 * A row of text choices with an underline that slides to the chosen one.
 * Used for the app language and the reading language.
 */
export function Segmented({ label, options, value, onChange, tone = "onLight" }: SegmentedProps) {
  const group = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const root = group.current;
    // The underline follows the words, not the button, which is never
    // narrower than the touch minimum.
    const active = root?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"] > span`);
    if (!root || !active) return;
    const measure = () => {
      const rr = root.getBoundingClientRect();
      const ar = active.getBoundingClientRect();
      setLine({ x: ar.left - rr.left, w: ar.width });
    };
    measure();
    // Older browsers without ResizeObserver still follow window resizes.
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [value, options]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = options.findIndex((o) => o.value === value);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    onChange(next.value);
    group.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      className={[styles.group, styles[tone]].join(" ")}
      onKeyDown={onKeyDown}
      style={line ? ({ "--seg-x": `${line.x}px`, "--seg-w": `${line.w}` } as CSSProperties) : undefined}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-value={option.value}
            lang={option.lang}
            className={[styles.option, selected ? styles.selected : ""].join(" ")}
            onClick={() => onChange(option.value)}
          >
            <span>{option.label}</span>
          </button>
        );
      })}
      {line ? <span className={styles.line} aria-hidden="true" /> : null}
    </div>
  );
}

/**
 * Swaps one text for another in place: the old line fades out while the new
 * one fades in on the same spot, so nothing below jumps.
 */
export function SwapText({ children, swapKey, className }: { children: ReactNode; swapKey: string; className?: string }) {
  const [shown, setShown] = useState({ key: swapKey, node: children, previous: null as ReactNode, previousKey: "" });
  if (shown.key !== swapKey) {
    setShown({ key: swapKey, node: children, previous: shown.node, previousKey: shown.key });
  } else if (shown.node !== children) {
    setShown({ ...shown, node: children });
  }
  return (
    <span className={[styles.swap, className ?? ""].join(" ").trim()}>
      {shown.previous !== null ? (
        <span
          key={`old-${shown.previousKey}`}
          className={styles.swapOld}
          aria-hidden="true"
          onAnimationEnd={() => setShown((s) => ({ ...s, previous: null, previousKey: "" }))}
        >
          {shown.previous}
        </span>
      ) : null}
      <span key={`new-${shown.key}`} className={shown.previous !== null ? styles.swapNew : undefined}>
        {shown.node}
      </span>
    </span>
  );
}
