import { describe, expect, it } from "vitest";
import {
  normaliseWhatsAppNumber,
  westernDigits,
  whatsAppLink,
} from "@/lib/voicecard/whatsapp";

// Characters are built from code points so this file stays plain ASCII.
const chars = (...codes: number[]) => String.fromCodePoint(...codes);
const arabicIndic = (digits: string) =>
  [...digits].map((digit) => chars(0x0660 + Number(digit))).join("");
const easternArabicIndic = (digits: string) =>
  [...digits].map((digit) => chars(0x06f0 + Number(digit))).join("");
const RLM = chars(0x200f);
const LRM = chars(0x200e);
const LRI = chars(0x2066);
const PDI = chars(0x2069);
const UAE_MOBILE = "971501234567";

describe("westernDigits", () => {
  it("turns both kinds of Arabic digits into 0 to 9 and leaves other text alone", () => {
    expect(westernDigits(arabicIndic("0123456789"))).toBe("0123456789");
    expect(westernDigits(easternArabicIndic("0123456789"))).toBe("0123456789");
    expect(westernDigits(`+${arabicIndic("971")} 50`)).toBe("+971 50");
  });
});

describe("normaliseWhatsAppNumber", () => {
  it("reads the usual ways of writing a UAE mobile number", () => {
    for (const typed of [
      "+971 50 123 4567",
      "+971-50-123-4567",
      "+971 (50) 123.4567",
      "00971 50 123 4567",
      "971501234567",
      "050 123 4567",
      "0501234567",
      "50 123 4567",
      "501234567",
      ` ${UAE_MOBILE} `,
    ]) {
      expect(normaliseWhatsAppNumber(typed), typed).toBe(UAE_MOBILE);
    }
  });

  it("reads numbers typed with Arabic digits and invisible direction marks", () => {
    expect(normaliseWhatsAppNumber(arabicIndic("0501234567"))).toBe(UAE_MOBILE);
    expect(normaliseWhatsAppNumber(`+${easternArabicIndic("971501234567")}`)).toBe(UAE_MOBILE);
    expect(normaliseWhatsAppNumber(`${RLM}+971 50 123 4567${LRM}`)).toBe(UAE_MOBILE);
    expect(normaliseWhatsAppNumber(`${LRI}050 123 4567${PDI}`)).toBe(UAE_MOBILE);
  });

  it("keeps numbers from other countries as typed with their country code", () => {
    expect(normaliseWhatsAppNumber("+44 20 7946 0958")).toBe("442079460958");
    expect(normaliseWhatsAppNumber("+1 (415) 555-2671")).toBe("14155552671");
    expect(normaliseWhatsAppNumber("0091 98765 43210")).toBe("919876543210");
  });

  it("uses another default country code for a number typed with a leading 0", () => {
    expect(normaliseWhatsAppNumber("098765 43210", "91")).toBe("919876543210");
  });

  it("refuses text that is not a phone number", () => {
    for (const typed of [
      "",
      "   ",
      "+",
      "abc",
      "12345",
      "+0971501234567",
      "+971 50 123 4567 ext 2",
      "+97150123456789012",
      "971-50-123-4567#",
      "tel:+971501234567",
    ]) {
      expect(normaliseWhatsAppNumber(typed), typed).toBeNull();
    }
  });
});

describe("whatsAppLink", () => {
  it("matches the example on WhatsApp's click to chat help page", () => {
    expect(whatsAppLink("15551234567", "I'm interested in your car for sale")).toBe(
      "https://wa.me/15551234567?text=I'm%20interested%20in%20your%20car%20for%20sale",
    );
  });

  it("encodes Arabic text and the characters that would break the link", () => {
    const hello = chars(0x0645, 0x0631, 0x062d, 0x0628, 0x0627);
    expect(whatsAppLink(UAE_MOBILE, hello)).toBe(
      `https://wa.me/${UAE_MOBILE}?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7`,
    );
    expect(whatsAppLink(UAE_MOBILE, "a&b=c?d#e+f")).toBe(
      `https://wa.me/${UAE_MOBILE}?text=a%26b%3Dc%3Fd%23e%2Bf`,
    );
    expect(whatsAppLink(UAE_MOBILE, "line one\nline two")).toBe(
      `https://wa.me/${UAE_MOBILE}?text=line%20one%0Aline%20two`,
    );
  });

  it("leaves the text out when there is none", () => {
    expect(whatsAppLink(UAE_MOBILE, "  ")).toBe(`https://wa.me/${UAE_MOBILE}`);
  });

  it("refuses a number that is not in the stored format", () => {
    expect(() => whatsAppLink("+971501234567", "hi")).toThrow();
    expect(() => whatsAppLink("0501234567", "hi")).toThrow();
    expect(() => whatsAppLink("", "hi")).toThrow();
  });
});
