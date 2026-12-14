// Reading languages a visitor can pick in a Majlis room.
//
// To add a language, add one entry here. The server translates every line
// into each language a phone in the room reads, and the screens list the
// entries in this order. The code is also the key of the language in a
// line's translations.

export type ReadingLanguage = {
  // ISO 639-1 code.
  code: string;
  // The name the translation prompt uses.
  englishName: string;
  // The name the language picker shows, in the language itself.
  nativeName: string;
  dir: "ltr" | "rtl";
};

export const READING_LANGUAGES: readonly ReadingLanguage[] = [
  { code: "en", englishName: "English", nativeName: "English", dir: "ltr" },
  { code: "hi", englishName: "Hindi", nativeName: "हिन्दी", dir: "ltr" },
  { code: "ur", englishName: "Urdu", nativeName: "اردو", dir: "rtl" },
];

// A phone that reads the Arabic captions only. It needs no translation.
export const ARABIC_ONLY = "ar";
// Arabic named in its own script, next to the reading languages' names.
export const ARABIC_NATIVE_NAME = "\u0627\u0644\u0639\u0631\u0628\u064a\u0629";

const BY_CODE = new Map(READING_LANGUAGES.map((language) => [language.code, language]));

export function readingLanguage(code: string): ReadingLanguage | undefined {
  return BY_CODE.get(code);
}

// True for the codes a phone may pick: a reading language or Arabic only.
export function isPickableLanguage(code: unknown): code is string {
  return typeof code === "string" && (code === ARABIC_ONLY || BY_CODE.has(code));
}

// True for the codes lines can be translated into.
export function isTranslationLanguage(code: unknown): code is string {
  return typeof code === "string" && BY_CODE.has(code);
}

// Keeps the translation languages of `codes`, once each, in list order.
export function translationLanguages(codes: readonly string[]): string[] {
  const wanted = new Set(codes);
  return READING_LANGUAGES.filter((language) => wanted.has(language.code)).map(
    (language) => language.code,
  );
}
