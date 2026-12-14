// Small text helpers for the Voice card screens.

// Fills {name} style slots in an interface string. A slot without a value
// is left as it is, so a missing value shows instead of vanishing.
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (slot, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : slot,
  );
}

// A day such as "14 December 2026", in Dubai time so the server and the
// phone write the same day. Arabic keeps Western digits, as the rest of the
// app does. An unreadable time gives an empty string.
export function formatDay(isoTime: string, lang: "ar" | "en"): string {
  const time = Date.parse(isoTime);
  if (Number.isNaN(time)) return "";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Dubai",
  }).format(time);
}

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F]/;
const LATIN_LETTER = /[A-Za-z]/;

// The language a name or place is written in, as far as its letters show,
// so a screen reader reads it with the right voice. Undefined when it
// shows neither, such as digits only.
export function scriptLang(text: string): "ar" | "en" | undefined {
  if (ARABIC_LETTER.test(text)) return "ar";
  return LATIN_LETTER.test(text) ? "en" : undefined;
}
