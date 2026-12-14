"use client";

import { useCallback, useSyncExternalStore } from "react";
import { applyTextSize, TEXT_SIZE_KEY, TEXT_SIZES, type TextSize } from "./textSize";

export { applyTextSize, CAPTION_SCALE, TEXT_SIZE_KEY, TEXT_SIZES, type TextSize } from "./textSize";

// Settings chosen on the More screen, kept in this browser only. The app
// language lives in i18n/LanguageProvider; these two are the others.
//
//   rawi.readingLang  the language of the line under each caption:
//                     en, hi, ur, or ar for Arabic only. A Majlis join
//                     screen can start from it.
//   rawi.textSize     the size of Arabic captions: normal, large or larger.
//                     It is also written to <html data-text-size>, so any
//                     caption style can scale with --caption-scale.

export const READING_LANG_KEY = "rawi.readingLang";
const CHANGE_EVENT = "rawi:settings";

export const READING_LANGS = ["en", "hi", "ur", "ar"] as const;
export type ReadingLang = (typeof READING_LANGS)[number];

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readReadingLang(): ReadingLang {
  const stored = read(READING_LANG_KEY);
  return (READING_LANGS as readonly string[]).includes(stored ?? "") ? (stored as ReadingLang) : "en";
}

export function readTextSize(): TextSize {
  const stored = read(TEXT_SIZE_KEY);
  return (TEXT_SIZES as readonly string[]).includes(stored ?? "") ? (stored as TextSize) : "normal";
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Without storage the choice lasts until the page closes.
  }
}

function write(key: string, value: string): void {
  store(key, value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Keeps a reading language at once without redrawing the screens that show
 * it. The More screen stores the choice first and redraws inside a
 * crossfade that starts a frame later, so leaving the page straight after
 * the tap still keeps it.
 */
export function storeReadingLang(lang: ReadingLang): void {
  store(READING_LANG_KEY, lang);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useReadingLang(): [ReadingLang, (lang: ReadingLang) => void] {
  const value = useSyncExternalStore<ReadingLang>(subscribe, readReadingLang, () => "en");
  const set = useCallback((lang: ReadingLang) => write(READING_LANG_KEY, lang), []);
  return [value, set];
}

export function useTextSize(): [TextSize, (size: TextSize) => void] {
  const value = useSyncExternalStore<TextSize>(subscribe, readTextSize, () => "normal");
  const set = useCallback((size: TextSize) => {
    write(TEXT_SIZE_KEY, size);
    applyTextSize(size);
  }, []);
  return [value, set];
}
