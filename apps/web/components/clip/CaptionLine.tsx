"use client";

import { Fragment, useEffect, useMemo, useRef } from "react";
import type { Segment } from "@/lib/asr/contract";
import { findTermSpans, splitCaption } from "@/lib/glossary/match";
import { termById } from "@/lib/glossary/terms";
import { TermCard } from "@/components/clip/TermCard";

export type LineTranslation =
  | { status: "pending" }
  | { status: "done"; text: string }
  | { status: "unavailable" };

type CaptionLineProps = {
  segment: Segment;
  timeLabel: string;
  active: boolean;
  translation: LineTranslation | undefined;
  openTermId: string | null;
  onSeek: () => void;
  onToggleTerm: (termId: string) => void;
};

// One caption: its time, the Arabic line with heritage terms as buttons, the
// English line, and the explanation of the term that was tapped.
export function CaptionLine({
  segment,
  timeLabel,
  active,
  translation,
  openTermId,
  onSeek,
  onToggleTerm,
}: CaptionLineProps) {
  const ref = useRef<HTMLLIElement>(null);
  const parts = useMemo(
    () => splitCaption(segment.text, findTermSpans(segment.text)),
    [segment.text],
  );
  const termIds = useMemo(
    () => [
      ...new Set(parts.flatMap((part) => (part.kind === "term" ? [part.termId] : []))),
    ],
    [parts],
  );
  const openTerm = openTermId ? termById(openTermId) : undefined;

  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  return (
    <li
      ref={ref}
      aria-current={active ? "true" : undefined}
      data-testid="caption-line"
      className={`border-s-4 ps-2 ${active ? "border-current font-bold" : "border-transparent"}`}
    >
      <button
        type="button"
        className="min-h-11 min-w-11 text-sm underline"
        onClick={onSeek}
        aria-label={`Play from ${timeLabel}`}
      >
        {timeLabel}
      </button>
      <p lang="ar" dir="rtl" className="text-xl leading-loose" data-testid="caption-ar">
        {parts.map((part, index) =>
          part.kind === "text" ? (
            <span key={index}>{part.text}</span>
          ) : (
            <button
              key={index}
              type="button"
              className="underline decoration-2 underline-offset-4"
              aria-expanded={openTermId === part.termId}
              data-term-id={part.termId}
              onClick={() => onToggleTerm(part.termId)}
            >
              {part.text}
            </button>
          ),
        )}
      </p>
      <p lang="en" dir="ltr" data-testid="caption-en" className="font-normal">
        {translation?.status === "done" && translation.text}
        {translation?.status === "pending" && "Translating."}
        {translation?.status === "unavailable" && "(No English line.)"}
      </p>
      {termIds.length > 0 && (
        <p dir="ltr" className="text-sm font-normal" data-testid="term-chips">
          Heritage terms:{" "}
          {termIds.map((termId, index) => (
            // The comma is real text, so two names never read as one word
            // when the line is copied or read aloud.
            <Fragment key={termId}>
              {index > 0 && ", "}
              <button
                type="button"
                className="min-h-11 underline"
                aria-expanded={openTermId === termId}
                data-testid="term-chip"
                onClick={() => onToggleTerm(termId)}
              >
                {termById(termId)?.transliteration ?? termId}
              </button>
            </Fragment>
          ))}
        </p>
      )}
      {openTerm && (
        <TermCard term={openTerm} onClose={() => onToggleTerm(openTerm.id)} />
      )}
    </li>
  );
}
