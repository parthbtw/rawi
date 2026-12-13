// A caption line as the Listen screen draws it: word by word, in the order
// lib/live/reveal.ts plans their reveal, with the heritage words marked.

import { findTermSpans, type TermSpan } from "@/lib/glossary/match";

export type CaptionWord = {
  text: string;
  // Position in the line's text, end not included.
  start: number;
  end: number;
  // The glossary term this word belongs to, if any.
  termId: string | null;
  // The first word of that term: where a new word flies from.
  termStart: boolean;
};

// Splits at white space, the same words captionWords() counts.
export function captionParts(text: string, spans: readonly TermSpan[] = findTermSpans(text)): CaptionWord[] {
  const words: CaptionWord[] = [];
  const seen = new Set<TermSpan>();
  for (const match of text.matchAll(/\S+/g)) {
    const start = match.index;
    const end = start + match[0].length;
    const span = spans.find((candidate) => candidate.start < end && start < candidate.end) ?? null;
    const termStart = span !== null && !seen.has(span);
    if (span !== null) seen.add(span);
    words.push({ text: match[0], start, end, termId: span?.termId ?? null, termStart });
  }
  return words;
}

// The glossary ids heard in a line, each once, in reading order.
export function termIds(words: readonly CaptionWord[]): string[] {
  const ids: string[] = [];
  for (const word of words) {
    if (word.termId !== null && !ids.includes(word.termId)) ids.push(word.termId);
  }
  return ids;
}
