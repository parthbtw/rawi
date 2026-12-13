"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { duration as durationTokens, easing, num } from "@/design/tokens";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Caption.module.css";

/** A heritage term inside the caption text, by character position. */
export type CaptionMark = { start: number; end: number; id: string };

export type CaptionLineProps = {
  /** The Arabic caption so far. */
  text: string;
  /** A final line no longer changes: its words stop arriving. */
  final?: boolean;
  /** The line in the reading language, under the Arabic. */
  translation?: string;
  /** Language of the translation, such as "en", "hi" or "ur". */
  translationLang?: string;
  /** "pending" keeps the translation's space so the line never grows later. */
  translationState?: "none" | "pending" | "ready" | "failed";
  /**
   * How many lines of translation to keep while it is pending, for long
   * lines whose translation will wrap. Default 1.
   */
  translationLines?: number;
  /** Heritage terms found in the text (lib/glossary findTermSpans). */
  marks?: CaptionMark[];
  /** Terms heard for the first time in this line: they light up. */
  freshMarks?: readonly string[];
  /** Opens the word sheet for a heritage term. */
  onMarkClick?: (id: string, element: HTMLElement) => void;
  /** Words arrive one after another, from blurred to sharp. Off for saved captions. */
  animate?: boolean;
  size?: "phone" | "stage";
  /** light: black text on white. dark: white text on a dark ground. */
  tone?: "light" | "dark";
};

/** A piece of the line: a whole word, or the part of a word a term covers. */
type Piece = { text: string; start: number; markId?: string; spaceBefore: boolean };

const PUNCTUATION = /^[\p{P}\p{S}]+$/u;

/**
 * Cuts the line into words. A word that holds a heritage term is cut once
 * more only where the rest is punctuation (such as a full stop), so the mark
 * stops before it; letters and vowel marks always stay with their word.
 */
function splitPieces(text: string, marks: CaptionMark[]): Piece[] {
  const pieces: Piece[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    let cursor = start;
    let first = true;
    const push = (from: number, to: number, markId?: string) => {
      if (to <= from) return;
      pieces.push({ text: text.slice(from, to), start: from, markId, spaceBefore: first && pieces.length > 0 });
      first = false;
    };
    for (const mark of marks) {
      if (mark.end <= cursor || mark.start >= end) continue;
      let from = Math.max(cursor, mark.start);
      let to = Math.min(end, mark.end);
      if (from > cursor && !PUNCTUATION.test(text.slice(cursor, from))) from = cursor;
      if (to < end && !PUNCTUATION.test(text.slice(to, end))) to = end;
      push(cursor, from);
      push(from, to, mark.id);
      cursor = to;
    }
    push(cursor, end);
  }
  return pieces;
}

/**
 * One caption line: large Arabic with the reading language under it.
 * New words slide in from blurred to sharp, one after another. Once the line
 * is final its text never changes, and the translation's space is kept while
 * it loads, so the line does not grow or jump when it arrives.
 */
export function CaptionLine({
  text,
  final = false,
  translation,
  translationLang = "en",
  translationState = translation ? "ready" : "none",
  translationLines = 1,
  marks = [],
  freshMarks = [],
  onMarkClick,
  animate = true,
  size = "phone",
  tone = "light",
}: CaptionLineProps) {
  const { t } = useLanguage();
  const words = splitPieces(text, [...marks].sort((a, b) => a.start - b.start));
  // Words already on screen before this render keep still; only the new ones
  // get a delay, counted from the first new word.
  const [seen, setSeen] = useState({ count: words.length, base: animate ? 0 : words.length });
  if (seen.count !== words.length) {
    setSeen({ count: words.length, base: Math.min(seen.count, words.length) });
  }

  const classes = [styles.line, styles[size], styles[tone], final ? styles.final : styles.partial].join(" ");
  const pendingLines = translationState === "pending" ? Math.max(1, Math.round(translationLines) || 1) : 1;
  const parts: ReactNode[] = [];
  words.forEach((word, index) => {
    if (word.spaceBefore) parts.push(" ");
    const isNew = animate && index >= seen.base;
    const style = isNew
      ? ({ "--word-delay": `calc(${index - seen.base} * var(--duration-caption-word-gap))` } as CSSProperties)
      : undefined;
    const wordClass = [styles.word, isNew ? styles.arrive : ""].join(" ");
    if (word.markId) {
      const fresh = freshMarks.includes(word.markId);
      const termClass = [wordClass, styles.term, fresh ? styles.fresh : ""].join(" ");
      parts.push(
        onMarkClick ? (
          <button
            key={word.start}
            type="button"
            className={termClass}
            style={style}
            data-term-id={word.markId}
            onClick={(event) => onMarkClick(word.markId as string, event.currentTarget)}
          >
            {word.text}
          </button>
        ) : (
          <mark key={word.start} className={termClass} style={style} data-term-id={word.markId}>
            {word.text}
          </mark>
        ),
      );
      return;
    }
    parts.push(
      <span key={word.start} className={wordClass} style={style}>
        {word.text}
      </span>,
    );
  });

  return (
    <div className={classes}>
      <p className={styles.arabic} lang="ar" dir="rtl">
        {parts}
        {!final ? <span className={styles.listening} aria-hidden="true" /> : null}
      </p>
      {translationState !== "none" ? (
        <p
          className={[styles.translation, translationState === "ready" ? styles.ready : ""].join(" ")}
          style={pendingLines > 1 ? ({ "--translation-lines": pendingLines } as CSSProperties) : undefined}
          lang={translationLang}
          dir="auto"
        >
          {translationState === "ready" ? translation : null}
          {translationState === "pending"
            ? Array.from({ length: pendingLines }, (_, line) => (
                <span key={line} className={styles.pendingLine} aria-hidden="true">
                  <span className={styles.pending} />
                </span>
              ))
            : null}
          {translationState === "failed" ? <span className={styles.failed}>{t.caption.translationFailed}</span> : null}
        </p>
      ) : null}
    </div>
  );
}

type CaptionListProps = {
  children: ReactNode;
  /** The last final line, read out once by screen readers. */
  announce?: string;
  className?: string;
  /** Accessible name, such as "Captions". */
  label: string;
};

/**
 * The scrolling list of caption lines. It follows new lines while the reader
 * is at the bottom and stays put when they scroll up to read.
 */
export function CaptionList({ children, announce, className, label }: CaptionListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const inner = content.current;
    if (!box || !inner) return;
    // The list follows new lines while the reader is at the bottom. Only a
    // scroll up by the reader stops that: the list's own smooth scroll goes
    // down, so its first steps (still far from the bottom) never stop it.
    let atBottom = true;
    let lastTop = box.scrollTop;
    const onScroll = () => {
      const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
      if (distance < 80) atBottom = true;
      else if (box.scrollTop < lastTop - 1) atBottom = false;
      lastTop = box.scrollTop;
    };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const follow = () => {
      if (atBottom) box.scrollTo({ top: box.scrollHeight, behavior: reduce?.matches ? "auto" : "smooth" });
    };
    // Older browsers without ResizeObserver follow new lines instead.
    const observer =
      typeof ResizeObserver === "undefined" ? new MutationObserver(follow) : new ResizeObserver(follow);
    if (observer instanceof MutationObserver) {
      observer.observe(inner, { childList: true, subtree: true, characterData: true });
    } else {
      observer.observe(inner);
    }
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, []);
  return (
    <div ref={scroller} className={[styles.list, className ?? ""].join(" ").trim()} aria-label={label} role="region">
      <div ref={content} className={styles.listInner}>
        {children}
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}

/**
 * Sends a copy of a heritage word to the Word passport icon: it lifts off the
 * caption, travels on a short arc and fades into the target. With reduced
 * motion it resolves at once, and the counter simply rolls.
 */
export function flyTo(source: HTMLElement, target: HTMLElement): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("animate" in source)) {
    return Promise.resolve();
  }
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const ghost = document.createElement("span");
  ghost.textContent = source.textContent;
  ghost.className = styles.ghost;
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = `${from.left}px`;
  ghost.style.top = `${from.top}px`;
  ghost.style.width = `${from.width}px`;
  ghost.style.height = `${from.height}px`;
  ghost.style.font = getComputedStyle(source).font;
  document.body.appendChild(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const lift = Math.min(120, Math.abs(dy) * 0.35 + 40);
  // Read from the token file: the built CSS may write 700ms as .7s.
  const duration = num(durationTokens.heritageFly);
  const animation = ghost.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - lift}px) scale(0.8)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.25)`, opacity: 0 },
    ],
    { duration, easing: easing.fly.value, fill: "forwards" },
  );
  return animation.finished.then(
    () => ghost.remove(),
    () => ghost.remove(),
  );
}
