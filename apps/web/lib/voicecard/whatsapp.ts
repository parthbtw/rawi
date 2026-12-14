// The WhatsApp button of a Voice card.
//
// Link format from WhatsApp's help page "How to use click to chat"
// (faq.whatsapp.com/5913398998672934, read 13 December 2026):
// https://wa.me/<number>?text=<urlencodedtext>, where the number is a full
// phone number in international format, without a plus sign, zeros in front,
// brackets or dashes.

// Numbers typed with no country code are read as UAE numbers.
export const DEFAULT_COUNTRY_CODE = "971";

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

// Turns Arabic-Indic and Eastern Arabic-Indic digits into 0 to 9, since a
// phone with an Arabic keyboard can type either.
export function westernDigits(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      out += char;
    }
  }
  return out;
}

// Spaces, dashes, dots, slashes, brackets and the invisible direction marks
// that Arabic text input can add: LRM, RLM, ALM, the embeddings and
// overrides LRE to RLO, and the isolates LRI to PDI.
const DIRECTION_MARKS = [
  0x200e, 0x200f, 0x061c, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068,
  0x2069,
]
  .map((code) => String.fromCodePoint(code))
  .join("");
const SEPARATORS = new RegExp(`[\\s\\-./()${DIRECTION_MARKS}]`, "g");

// Returns the number as WhatsApp wants it (digits only, country code first),
// or null when the text is not a phone number.
//
//   +971 50 123 4567, 00971501234567  -> 971501234567
//   050 123 4567 (UAE, leading 0)       -> 971501234567
//   50 123 4567 (UAE mobile, no 0)      -> 971501234567
export function normaliseWhatsAppNumber(
  input: string,
  defaultCountryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  const compact = westernDigits(input).replace(SEPARATORS, "");
  let digits: string;
  if (compact.startsWith("+")) {
    digits = compact.slice(1);
  } else if (compact.startsWith("00")) {
    digits = compact.slice(2);
  } else if (compact.startsWith("0")) {
    digits = defaultCountryCode + compact.slice(1);
  } else if (defaultCountryCode === "971" && /^5\d{8}$/.test(compact)) {
    digits = defaultCountryCode + compact;
  } else {
    digits = compact;
  }
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits;
}

export function whatsAppLink(number: string, message: string): string {
  if (!/^[1-9]\d{7,14}$/.test(number)) {
    throw new Error("The WhatsApp number must be digits in international format.");
  }
  const text = message.trim();
  return text === ""
    ? `https://wa.me/${number}`
    : `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
