// Small text helpers for the Voice card screens.

import { formatTime } from "@/lib/clip/samples";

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

// When each line starts, as its play button on the card page says it: whole
// seconds, as elsewhere in the app, except for lines that start in the same
// second. Those get tenths, or hundredths or thousandths when tenths still
// match, so no two buttons show the same time. Only lines that start at the
// very same moment share a time.
export function lineStartTimes(starts: readonly number[]): string[] {
  const whole = starts.map((start) => formatTime(start));
  return starts.map((start, index) => {
    const same = starts.filter((_, other) => whole[other] === whole[index]);
    const moments = new Set(same).size;
    if (moments > 1) {
      for (const digits of [1, 2, 3]) {
        const times = new Set(same.map((other) => timeTo(other, digits)));
        if (times.size === moments) return timeTo(start, digits);
      }
    }
    return whole[index];
  });
}

// A time such as 0:01.6, cut off rather than rounded so it stays inside the
// second the whole-second time names. Starts are kept to the millisecond;
// the small nudge keeps 4.35 from reading as 4.34 after multiplying.
function timeTo(seconds: number, digits: number): string {
  const scale = 10 ** digits;
  const steps = Math.floor(Math.max(0, seconds) * scale + 1e-6);
  return `${formatTime(Math.floor(steps / scale))}.${String(steps % scale).padStart(digits, "0")}`;
}
