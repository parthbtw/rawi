import { describe, expect, it } from "vitest";
import {
  MAX_LINES,
  MAX_LINE_CHARS,
  MAX_NAME_CHARS,
  MAX_OFFER_CHARS,
  MAX_PLACE_CHARS,
  MAX_TOTAL_CHARS,
} from "@/lib/voicecard/limits";
import { cleanText, isCardId, parseCreateRequest } from "@/lib/voicecard/validate";

const chars = (...codes: number[]) => String.fromCodePoint(...codes);
const RLM = chars(0x200f);
const ZWSP = chars(0x200b);
const RLO = chars(0x202e);
const BOM = chars(0xfeff);
const BELL = chars(0x0007);

function body(overrides: Record<string, unknown> = {}) {
  return {
    consent: { given: true, version: "1", language: "ar" },
    speaker_name: "Umm Saeed",
    place: "Liwa",
    whatsapp: "050 123 4567",
    model_id: "parthbtw/rawi-emirati-asr",
    lines: [
      { id: 0, start: 0.2, end: 2.4, text_ar: "العريس لبس البشت.", model_text_ar: "العريس لبس البشت." },
      { id: 1, start: 2.4, end: 5, text_ar: "الصالونة غدانا.", model_text_ar: "الصالونه غدانا." },
    ],
    ...overrides,
  };
}

function parse(value: unknown) {
  return parseCreateRequest(typeof value === "string" ? value : JSON.stringify(value));
}

function line(id: number, start: number, end: number, text = "كلام") {
  return { id, start, end, text_ar: text, model_text_ar: text };
}

function stall(overrides: Record<string, unknown> = {}) {
  return body({
    consent: { given: true, version: "stall-1", language: "en" },
    kind: "stall",
    speaker_name: "  Example date stall ",
    offer: " Fresh dates\nand date syrup ",
    place: "Liwa",
    whatsapp: null,
    ...overrides,
  });
}

describe("parseCreateRequest for a stall card", () => {
  it("accepts a stall card and keeps the business name and what it sells", () => {
    const result = parse(stall());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      consentVersion: "stall-1",
      consentLanguage: "en",
      kind: "stall",
      speakerName: "Example date stall",
      offer: "Fresh dates and date syrup",
      place: "Liwa",
      whatsapp: null,
    });
  });

  it("reads a card that names no kind, or kind null, as a person card", () => {
    for (const kind of [undefined, null, "person"]) {
      const result = parse(body({ kind }));
      expect(result.ok && result.value.kind).toBe("person");
      expect(result.ok && result.value.offer).toBeNull();
    }
  });

  it("refuses a kind that is not person or stall", () => {
    for (const kind of ["shop", "Stall", 1, true, {}]) {
      const result = parse(stall({ kind }));
      expect(result).toMatchObject({ ok: false, status: 400, code: "invalid_request" });
    }
  });

  it("needs what the stall sells, with 1 to 80 characters", () => {
    for (const offer of [undefined, null, "", "   ", `${RLM}${ZWSP}`, 7]) {
      expect(parse(stall({ offer })).ok).toBe(false);
    }
    const camel = "\u{1F42A}";
    expect(MAX_OFFER_CHARS).toBe(80);
    expect(parse(stall({ offer: camel.repeat(MAX_OFFER_CHARS) })).ok).toBe(true);
    expect(parse(stall({ offer: camel.repeat(MAX_OFFER_CHARS + 1) })).ok).toBe(false);
    expect(parse(stall({ offer: "d".repeat(MAX_OFFER_CHARS + 1) })).ok).toBe(false);
  });

  it("needs a business or stall name and a place", () => {
    const noName = parse(stall({ speaker_name: "  " }));
    expect(noName).toMatchObject({ ok: false, code: "invalid_request" });
    expect(!noName.ok && noName.message).toContain("business or stall name");
    expect(parse(stall({ place: "" })).ok).toBe(false);
    expect(parse(stall({ place: undefined })).ok).toBe(false);
  });

  it("keeps the WhatsApp number optional on a stall card", () => {
    expect(parse(stall({ whatsapp: undefined })).ok).toBe(true);
    const withNumber = parse(stall({ whatsapp: "+971 50 123 4567" }));
    expect(withNumber.ok && withNumber.value.whatsapp).toBe("971501234567");
  });

  it("refuses an offer on a person card", () => {
    const result = parse(body({ offer: "Fresh dates" }));
    expect(result).toMatchObject({ ok: false, code: "invalid_request" });
    expect(parse(body({ offer: null })).ok).toBe(true);
  });

  it("takes only the consent text of the card's own kind", () => {
    const stallWithPersonText = parse(
      stall({ consent: { given: true, version: "1", language: "en" } }),
    );
    expect(stallWithPersonText).toMatchObject({ ok: false, code: "consent_required" });
    const personWithStallText = parse(
      body({ consent: { given: true, version: "stall-1", language: "ar" } }),
    );
    expect(personWithStallText).toMatchObject({ ok: false, code: "consent_required" });
    expect(parse(stall({ consent: { given: false, version: "stall-1", language: "en" } }))).toMatchObject({
      ok: false,
      code: "consent_required",
    });
  });
});

describe("parseCreateRequest", () => {
  it("accepts a complete card and cleans what it keeps", () => {
    const result = parse(
      body({
        speaker_name: `  Umm${RLM}  Saeed\n`,
        place: " Liwa ",
        whatsapp: "+971 50 123 4567",
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        consentVersion: "1",
        consentLanguage: "ar",
        kind: "person",
        speakerName: "Umm Saeed",
        offer: null,
        place: "Liwa",
        whatsapp: "971501234567",
        modelId: "parthbtw/rawi-emirati-asr",
        lines: [
          { id: 0, start: 0.2, end: 2.4, text_ar: "العريس لبس البشت.", model_text_ar: "العريس لبس البشت." },
          { id: 1, start: 2.4, end: 5, text_ar: "الصالونة غدانا.", model_text_ar: "الصالونه غدانا." },
        ],
      },
    });
  });

  it("reads consent before anything else", () => {
    const refusals = [
      body({ consent: undefined }),
      body({ consent: { given: "true", version: "1", language: "ar" } }),
      body({ consent: { given: false, version: "1", language: "ar" } }),
      body({ consent: { given: true, version: "2", language: "ar" } }),
      body({ consent: { given: true, version: 1, language: "ar" } }),
      body({ consent: { given: true, version: "1", language: "fr" } }),
      body({ consent: [true] }),
      // Everything else is wrong too, and consent is still the reason given.
      { consent: { given: false }, speaker_name: "", lines: [] },
    ];
    for (const refused of refusals) {
      const result = parse(refused);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("consent_required");
        expect(result.status).toBe(400);
      }
    }
    const english = parse(body({ consent: { given: true, version: "1", language: "en" } }));
    expect(english.ok && english.value.consentLanguage).toBe("en");
  });

  it("refuses a body that is not a JSON object", () => {
    for (const raw of ["", "not json", "[]", "null", "42", '"text"']) {
      const result = parse(raw);
      expect(result.ok, raw).toBe(false);
      if (!result.ok) expect(result.code).toBe("invalid_request");
    }
  });

  it("needs a name and a place within their lengths, counted in characters", () => {
    const arabicName = "م".repeat(MAX_NAME_CHARS);
    expect(parse(body({ speaker_name: arabicName })).ok).toBe(true);
    expect(parse(body({ speaker_name: `${arabicName}م` })).ok).toBe(false);
    expect(parse(body({ speaker_name: "   " })).ok).toBe(false);
    expect(parse(body({ speaker_name: `${RLM}${ZWSP}${BOM}` })).ok).toBe(false);
    expect(parse(body({ speaker_name: 7 })).ok).toBe(false);
    expect(parse(body({ speaker_name: undefined })).ok).toBe(false);
    expect(parse(body({ place: "ل".repeat(MAX_PLACE_CHARS) })).ok).toBe(true);
    expect(parse(body({ place: "ل".repeat(MAX_PLACE_CHARS + 1) })).ok).toBe(false);
    expect(parse(body({ place: "" })).ok).toBe(false);
    expect(parse(body({ place: null })).ok).toBe(false);
    // An emoji is one character but two UTF-16 code units.
    const emojiName = "\u{1F42A}".repeat(MAX_NAME_CHARS);
    expect(emojiName.length).toBe(MAX_NAME_CHARS * 2);
    expect(parse(body({ speaker_name: emojiName })).ok).toBe(true);
    expect(parse(body({ speaker_name: `${emojiName}\u{1F42A}` })).ok).toBe(false);
  });

  it("treats the WhatsApp number as optional but refuses one that is not a number", () => {
    for (const empty of [null, "", undefined]) {
      const result = parse(body({ whatsapp: empty }));
      expect(result.ok && result.value.whatsapp).toBeNull();
    }
    for (const bad of ["call me", "12", 971501234567, ["+971501234567"]]) {
      const result = parse(body({ whatsapp: bad }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("invalid_whatsapp");
    }
  });

  it("needs the model id", () => {
    expect(parse(body({ model_id: "" })).ok).toBe(false);
    expect(parse(body({ model_id: "x".repeat(201) })).ok).toBe(false);
    expect(parse(body({ model_id: undefined })).ok).toBe(false);
  });

  it("needs 1 to 60 caption lines in time order inside the recording", () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, id) => line(id, id, id + 0.5));
    expect(parse(body({ lines: many(MAX_LINES) })).ok).toBe(true);
    expect(parse(body({ lines: many(MAX_LINES + 1) })).ok).toBe(false);
    expect(parse(body({ lines: [] })).ok).toBe(false);
    expect(parse(body({ lines: "line" })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, 0, 1), line(0, 1, 2)] })).ok).toBe(false);
    expect(parse(body({ lines: [{ ...line(0, 0, 1), id: 1.5 }] })).ok).toBe(false);
    expect(parse(body({ lines: [{ ...line(0, 0, 1), id: -1 }] })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, 2, 2)] })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, -0.1, 1)] })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, 1, 60.6)] })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, 1, 60.5)] })).ok).toBe(true);
    expect(parse(body({ lines: [{ ...line(0, 0, 1), start: "0" }] })).ok).toBe(false);
    expect(parse(body({ lines: [line(0, 0, 2), line(1, 1.5, 3)] })).ok).toBe(false);
    // Rounding in the recorder can leave a hundredth of a second of overlap.
    expect(parse(body({ lines: [line(0, 0, 2), line(1, 1.995, 3)] })).ok).toBe(true);
    expect(parse(body({ lines: [7] })).ok).toBe(false);
  });

  it("needs text in every line and caps the text", () => {
    expect(parse(body({ lines: [line(0, 0, 1, " \n ")] })).ok).toBe(false);
    expect(parse(body({ lines: [{ ...line(0, 0, 1), model_text_ar: undefined }] })).ok).toBe(
      false,
    );
    // The model may have written nothing for a line the person typed.
    expect(parse(body({ lines: [{ ...line(0, 0, 1), model_text_ar: "" }] })).ok).toBe(true);
    expect(parse(body({ lines: [line(0, 0, 1, "ك".repeat(MAX_LINE_CHARS))] })).ok).toBe(true);
    expect(parse(body({ lines: [line(0, 0, 1, "ك".repeat(MAX_LINE_CHARS + 1))] })).ok).toBe(
      false,
    );
    const perLine = 480;
    const count = Math.floor(MAX_TOTAL_CHARS / perLine) + 1;
    const tooMuch = Array.from({ length: count }, (_, id) =>
      line(id, id, id + 0.5, "ك".repeat(perLine)),
    );
    expect(parse(body({ lines: tooMuch })).ok).toBe(false);
    expect(parse(body({ lines: tooMuch.slice(0, count - 1) })).ok).toBe(true);
  });
});

describe("cleanText", () => {
  it("removes hidden characters, joins lines and spaces, and uses normal form C", () => {
    expect(cleanText(`a${RLO}b${BELL}c`)).toBe("abc");
    expect(cleanText(" one\n\ttwo   three ")).toBe("one two three");
    expect(cleanText(`one ${ZWSP} two`)).toBe("one two");
    expect(cleanText(`e${chars(0x0301)}`)).toBe(chars(0x00e9));
    expect(cleanText(`a${chars(0x200e)}b${RLM}c`)).toBe("abc");
  });

  it("keeps the joiners that emoji and some words need", () => {
    const farmer = `${chars(0x1f469)}${chars(0x200d)}${chars(0x1f33e)}`;
    expect(cleanText(`Umm Saeed ${farmer}`)).toBe(`Umm Saeed ${farmer}`);
    const nonJoiner = `${chars(0x0645)}${chars(0x06cc)}${chars(0x200c)}${chars(0x062e)}${chars(0x0648)}${chars(0x0627)}${chars(0x0647)}${chars(0x0645)}`;
    expect(cleanText(nonJoiner)).toBe(nonJoiner);
  });
});

describe("isCardId", () => {
  it("accepts only lowercase UUIDs", () => {
    expect(isCardId("0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
    expect(isCardId("0B6F3A2E-1C4D-4E5F-8A9B-0C1D2E3F4A5B")).toBe(false);
    expect(isCardId("example-heritage-2")).toBe(false);
    expect(isCardId("0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b/")).toBe(false);
    expect(isCardId("")).toBe(false);
  });
});
