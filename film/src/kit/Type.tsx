// The film's own text. English in Albert Sans, Arabic in Readex Pro, both
// from the app's font files. Words enter whole; Arabic is never split into
// letters and never letter-spaced.
import React from "react";
import { arrive, curves, prog, useT } from "./core";
import { color, font } from "./tokens";

export type Word = string | { w: string; accent?: boolean; color?: string };

type HeadlineProps = {
  /** One array of words per line. */
  lines: Word[][];
  /** Second at which the first word starts. */
  at: number;
  /** Second at which the headline starts to leave; leave out to stay. */
  out?: number;
  size?: number;
  weight?: number;
  color?: string;
  accent?: string;
  align?: "left" | "center" | "right";
  /** Seconds between words. */
  gap?: number;
  lineHeight?: number;
  style?: React.CSSProperties;
};

/**
 * A headline whose words rise into place one after the other, each sharpening
 * from a soft blur, and leave together.
 */
export const Headline: React.FC<HeadlineProps> = ({
  lines,
  at,
  out,
  size = 112,
  weight = 600,
  color: ink = color.white,
  accent = color.cyan,
  align = "left",
  gap = 0.13,
  lineHeight = 1.06,
  style,
}) => {
  const t = useT();
  let n = 0;
  const leave = out === undefined ? 0 : prog(t, out, 0.45, curves.leave);
  return (
    <div
      style={{
        fontFamily: font.latin,
        fontSize: size,
        fontWeight: weight,
        lineHeight,
        letterSpacing: "-0.028em",
        color: ink,
        textAlign: align,
        opacity: 1 - leave,
        transform: `translateY(${-leave * size * 0.18}px)`,
        filter: leave > 0 ? `blur(${leave * 8}px)` : undefined,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {lines.map((line, li) => (
        <div key={li}>
          {line.map((word, wi) => {
            const i = n++;
            const w = typeof word === "string" ? { w: word } : word;
            const a = arrive(t, at + i * gap, 0.7);
            return (
              <span
                key={wi}
                style={{
                  display: "inline-block",
                  marginRight: wi < line.length - 1 ? "0.26em" : 0,
                  color: w.color ?? (w.accent ? accent : undefined),
                  opacity: a.o,
                  transform: `translateY(${Math.round(a.move * size * 0.42)}px)`,
                  filter: a.done ? undefined : `blur(${a.soft * 10}px)`,
                }}
              >
                {w.w}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

type LabelProps = {
  children: React.ReactNode;
  at: number;
  out?: number;
  size?: number;
  color?: string;
  weight?: number;
  style?: React.CSSProperties;
};

/** A small plain label: the honesty lines and the names of things. Never under 24 px. */
export const Label: React.FC<LabelProps> = ({ children, at, out, size = 30, color: ink = "rgba(255,255,255,0.88)", weight = 500, style }) => {
  const t = useT();
  const a = arrive(t, at, 0.6);
  const o = a.o * (out === undefined ? 1 : 1 - prog(t, out, 0.35, curves.leave));
  return (
    <div
      style={{
        fontFamily: font.latin,
        fontSize: Math.max(26, size),
        fontWeight: weight,
        lineHeight: 1.3,
        letterSpacing: "0.005em",
        color: ink,
        opacity: o,
        transform: `translateY(${Math.round(a.move * 12)}px)`,
        filter: a.done ? undefined : `blur(${a.soft * 4}px)`,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/** Arabic text, always whole words, right to left, in the app's Arabic face. */
export const Ar: React.FC<{ children: React.ReactNode; size?: number; weight?: number; color?: string; style?: React.CSSProperties }> = ({
  children,
  size = 96,
  weight = 400,
  color: ink,
  style,
}) => (
  <span
    dir="rtl"
    lang="ar"
    style={{
      fontFamily: `${font.arabic}, ${font.latin}`,
      fontSize: size,
      fontWeight: weight,
      lineHeight: 1.6,
      color: ink,
      unicodeBidi: "isolate",
      ...style,
    }}
  >
    {children}
  </span>
);

type EnterProps = {
  at: number;
  out?: number;
  /** How far it travels on the way in, in px. Negative comes from above. */
  dist?: number;
  /** From the side instead: px to the right (positive) or left. */
  side?: number;
  dur?: number;
  blur?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
};

/** Anything that arrives like the film's text: a short rise out of a soft blur, and a quick leave. */
export const Enter: React.FC<EnterProps> = ({ at, out, dist = 36, side = 0, dur = 0.8, blur = 10, children, style }) => {
  const t = useT();
  const a = arrive(t, at, dur);
  const leave = out === undefined ? 0 : prog(t, out, 0.45, curves.leave);
  if (t < at || leave >= 1) return null;
  return (
    <div
      style={{
        opacity: a.o * (1 - leave),
        transform: `translate(${Math.round(a.move * side)}px, ${Math.round(a.move * dist - leave * 24)}px)`,
        filter: !a.done || leave > 0 ? `blur(${a.soft * blur + leave * 8}px)` : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
};
