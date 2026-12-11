import { isDropped, normalise, normaliseWithSources } from "@/lib/arabic/normalise";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";

// Finds glossary terms in a caption with the rules of the heritage term
// accuracy metric (eval/src/rawi_eval/heritage.py): a term matches as whole
// words, in its main spelling or any listed variant, and its first word may
// carry the short particles Arabic attaches to the next word ("and", "the",
// "with", "for", "like"). Suffixes are not stripped.

const ALEF = String.fromCodePoint(0x0627);
const LAM = String.fromCodePoint(0x0644);
const ARTICLE = ALEF + LAM;
const CONJUNCTIONS = String.fromCodePoint(0x0648, 0x0641); // wa, fa
const PREPOSITIONS = String.fromCodePoint(0x0628, 0x0643) + LAM; // bi, ka, li

// Optional conjunction, then either li fused with the article ("lil") or an
// optional preposition followed by an optional article.
const PREFIX = `[${CONJUNCTIONS}]?(?:${LAM}${LAM}|[${PREPOSITIONS}]?(?:${ARTICLE})?)`;
// For spellings that already start with the article: li fuses with it and
// the alef drops, so "al X" is written "lil X".
const FUSED_ARTICLE_PREFIX = `[${CONJUNCTIONS}]?${LAM}${LAM}`;

export type TermSource = {
  id: string;
  term: string;
  variants: readonly string[];
};

export type TermSpan = {
  // Position in the original caption text, end not included.
  start: number;
  end: number;
  termId: string;
};

type TermPattern = { termId: string; pattern: RegExp };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termPattern(term: TermSource): TermPattern | null {
  const forms = new Set(
    [term.term, ...term.variants].map(normalise).filter((form) => form !== ""),
  );
  if (forms.size === 0) return null;
  const alternatives: string[] = [];
  // Longest first, so a longer spelling wins over a shorter one it contains.
  const ordered = [...forms].sort(
    (a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0),
  );
  for (const form of ordered) {
    alternatives.push(PREFIX + escapeRegExp(form));
    if (form.startsWith(ARTICLE) && form.length > ARTICLE.length) {
      alternatives.push(
        FUSED_ARTICLE_PREFIX + escapeRegExp(form.slice(ARTICLE.length)),
      );
    }
  }
  // Normalised text has single spaces only, so a word boundary is the start,
  // the end or one space. No lookbehind, which older iPhones cannot run.
  return {
    termId: term.id,
    pattern: new RegExp(`(^| )(${alternatives.join("|")})(?= |$)`, "g"),
  };
}

export function buildTermPatterns(terms: readonly TermSource[]): TermPattern[] {
  const patterns: TermPattern[] = [];
  for (const term of terms) {
    const pattern = termPattern(term);
    if (pattern !== null) patterns.push(pattern);
  }
  return patterns;
}

let glossaryPatterns: TermPattern[] | null = null;

function defaultPatterns(): TermPattern[] {
  glossaryPatterns ??= buildTermPatterns(GLOSSARY_TERMS);
  return glossaryPatterns;
}

// Returns the terms found in `text`, in reading order and without overlaps.
// Where two terms overlap, the longer match is kept, so a full festival name
// wins over a shorter term inside it.
export function findTermSpans(
  text: string,
  patterns: TermPattern[] = defaultPatterns(),
): TermSpan[] {
  const normalised = normaliseWithSources(text);
  if (normalised.text === "") return [];

  const found: { start: number; end: number; termId: string }[] = [];
  for (const { termId, pattern } of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(normalised.text)) !== null) {
      const start = match.index + match[1].length;
      found.push({ start, end: start + match[2].length, termId });
    }
  }

  found.sort(
    (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const kept: typeof found = [];
  for (const candidate of found) {
    const overlaps = kept.some(
      (span) => candidate.start < span.end && span.start < candidate.end,
    );
    if (!overlaps) kept.push(candidate);
  }
  kept.sort((a, b) => a.start - b.start);

  return kept.map((span) => {
    const start = normalised.sources[span.start];
    const lastSource = normalised.sources[span.end - 1];
    let end =
      lastSource + String.fromCodePoint(text.codePointAt(lastSource) as number).length;
    // Keep diacritics and tatweel that follow the last letter inside the span.
    while (end < text.length) {
      const next = String.fromCodePoint(text.codePointAt(end) as number);
      if (!isDropped(next)) break;
      end += next.length;
    }
    return { start, end, termId: span.termId };
  });
}

export type CaptionPart =
  | { kind: "text"; text: string }
  | { kind: "term"; text: string; termId: string };

// Splits a caption into plain text and term parts for display.
export function splitCaption(text: string, spans: TermSpan[]): CaptionPart[] {
  const parts: CaptionPart[] = [];
  let position = 0;
  for (const span of spans) {
    if (span.start > position) {
      parts.push({ kind: "text", text: text.slice(position, span.start) });
    }
    parts.push({
      kind: "term",
      text: text.slice(span.start, span.end),
      termId: span.termId,
    });
    position = span.end;
  }
  if (position < text.length) {
    parts.push({ kind: "text", text: text.slice(position) });
  }
  return parts;
}
