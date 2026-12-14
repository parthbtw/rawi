import { findTermSpans } from "@/lib/glossary/match";
import { ARABIC_NATIVE_NAME, ARABIC_ONLY, READING_LANGUAGES, readingLanguage } from "@/lib/majlis/languages";
import type { MajlisLine } from "@/lib/majlis/types";

// How a room's lines are shown on a phone and on the big screen.

// A heritage term in a line, by character position, for CaptionLine.
export type LineMark = { start: number; end: number; id: string };

// A room shows up to a few hundred lines and draws them again whenever one
// arrives, so the terms of each text are found once.
const MARK_CACHE_SIZE = 600;
const markCache = new Map<string, LineMark[]>();

export function lineMarks(text: string): LineMark[] {
  const cached = markCache.get(text);
  if (cached !== undefined) return cached;
  const marks = findTermSpans(text).map((span) => ({ start: span.start, end: span.end, id: span.termId }));
  if (markCache.size >= MARK_CACHE_SIZE) {
    const oldest = markCache.keys().next().value;
    if (oldest !== undefined) markCache.delete(oldest);
  }
  markCache.set(text, marks);
  return marks;
}

// Glossary ids in a line, in reading order, once each. Worked out on the
// phone with the same matcher the server uses, so the words a reader sees
// underlined are the words that go to the passport.
export function lineTermIds(text: string): string[] {
  return [...new Set(lineMarks(text).map((mark) => mark.id))];
}

// A line waits this long for its translation before the phone says it
// could not be translated.
export const TRANSLATION_WAIT_MS = 20_000;

export type TranslationState = "none" | "pending" | "ready" | "failed";

export function translationOf(
  line: MajlisLine,
  lang: string,
  options: { arrivedAt: number | undefined; now: number; catchingUp: boolean },
): { state: TranslationState; text?: string } {
  if (lang === ARABIC_ONLY || readingLanguage(lang) === undefined) return { state: "none" };
  const text = line.tr[lang];
  if (typeof text === "string" && text !== "") return { state: "ready", text };
  if (options.catchingUp) return { state: "pending" };
  const arrivedAt = options.arrivedAt ?? options.now;
  return options.now - arrivedAt < TRANSLATION_WAIT_MS ? { state: "pending" } : { state: "failed" };
}

export type LanguageOption = { value: string; label: string; lang: string };

// The languages a reader can pick: Arabic only first, then each reading
// language named in its own script.
export function languageOptions(arabicOnlyLabel: string, uiLang: string): LanguageOption[] {
  return [
    { value: ARABIC_ONLY, label: arabicOnlyLabel, lang: uiLang },
    ...READING_LANGUAGES.map((language) => ({
      value: language.code,
      label: language.nativeName,
      lang: language.code,
    })),
  ];
}

export function languageDir(code: string): "ltr" | "rtl" {
  if (code === ARABIC_ONLY) return "rtl";
  return readingLanguage(code)?.dir ?? "ltr";
}

// A language's own name, such as "हिन्दी", or the code when it is unknown.
export function nativeName(code: string): string {
  if (code === ARABIC_ONLY) return ARABIC_NATIVE_NAME;
  return readingLanguage(code)?.nativeName ?? code;
}

// Formats micro US dollars as dollars and cents.
export function formatUsd(micro: number): string {
  return `$${(Math.max(0, micro) / 1_000_000).toFixed(2)}`;
}
