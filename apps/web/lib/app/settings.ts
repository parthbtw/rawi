import { useCallback, useSyncExternalStore } from "react";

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
export const TEXT_SIZE_KEY = "rawi.textSize";
const CHANGE_EVENT = "rawi:settings";

export const READING_LANGS = ["en", "hi", "ur", "ar"] as const;
export type ReadingLang = (typeof READING_LANGS)[number];

export const TEXT_SIZES = ["normal", "large", "larger"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** How much bigger captions get at each size. */
export const CAPTION_SCALE: Record<TextSize, number> = {
  normal: 1,
  large: 1.2,
  larger: 1.4,
};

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

/** Writes the text size onto <html>, where caption styles read it. */
export function applyTextSize(size: TextSize, root: HTMLElement = document.documentElement): void {
  root.dataset.textSize = size;
  root.style.setProperty("--caption-scale", String(CAPTION_SCALE[size]));
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Without storage the choice lasts until the page closes.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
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

/**
 * Runs before first paint (see app/(app)/layout.tsx), so captions never jump
 * from one size to another while the page loads.
 */
export const TEXT_SIZE_BOOT_SCRIPT = `(function(){try{var s=localStorage.getItem("${TEXT_SIZE_KEY}"),k={normal:1,large:1.2,larger:1.4};if(!k[s])s="normal";var d=document.documentElement;d.setAttribute("data-text-size",s);d.style.setProperty("--caption-scale",String(k[s]))}catch(e){}})();`;
