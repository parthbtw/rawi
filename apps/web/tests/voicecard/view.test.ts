import { describe, expect, it } from "vitest";
import { exampleCard } from "@/lib/voicecard/examples";
import type { PublicCard } from "@/lib/voicecard/types";
import {
  cardAddress,
  cardMorphName,
  cardPath,
  cardUrl,
  cardView,
  displayWhatsAppNumber,
  lineAt,
  linesEndedBetween,
} from "@/lib/voicecard/view";

const ORIGIN = "https://rawi-captions.vercel.app";
const ID = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";

function card(overrides: Partial<PublicCard> = {}): PublicCard {
  // A cast, because a partial of a person or stall card spreads into a
  // shape TypeScript cannot narrow back.
  return {
    id: ID,
    example: false,
    voice: null,
    published_at: "2026-12-14T10:00:00.000Z",
    speaker_name: "Umm Saeed",
    place: "Liwa",
    whatsapp: "971501234567",
    model_id: "parthbtw/rawi-emirati-asr",
    duration: 3,
    lines: [
      {
        id: 0,
        start: 0.3,
        end: 1.5,
        text_ar: "العريس لبس البشت.",
        edited: false,
        terms: ["bisht"],
        translations: { en: "The groom wore the bisht." },
      },
      {
        id: 1,
        start: 1.6,
        end: 2.8,
        text_ar: "الصالونة غدانا.",
        edited: true,
        terms: ["saloona"],
        translations: {},
      },
    ],
    terms: ["bisht", "saloona", "not-a-term-any-more"],
    pattern: { version: 1, columns: new Array(60).fill(0) },
    audio_url: `/api/cards/${ID}/audio`,
    ...overrides,
  } as PublicCard;
}

describe("cardView", () => {
  it("shows the story in the visitor's language, with the heritage words marked", () => {
    const view = cardView(card(), { language: "en", origin: ORIGIN });
    expect(view.lines.map((line) => line.translation)).toEqual(["The groom wore the bisht.", null]);
    expect(view.lines[0].parts).toEqual([
      { kind: "text", text: "العريس لبس " },
      { kind: "term", text: "البشت", termId: "bisht" },
      { kind: "text", text: "." },
    ]);
    expect(view.lines.map((line) => line.termIds)).toEqual([["bisht"], ["saloona"]]);
    expect(view.lines.map((line) => line.edited)).toEqual([false, true]);
    const arabic = cardView(card(), { language: "ar", origin: ORIGIN });
    expect(arabic.lines.map((line) => line.translation)).toEqual([null, null]);
  });

  it("explains each heritage word once and leaves out words the glossary no longer has", () => {
    const view = cardView(card(), { language: "en", origin: ORIGIN });
    expect(view.terms.map((term) => term.id)).toEqual(["bisht", "saloona"]);
    expect(view.terms[0]).toMatchObject({ term: "بشت", transliteration: "bisht" });
    expect(view.terms[0].explanation.length).toBeGreaterThan(10);
  });

  it("gives the card's own address for the QR code and a WhatsApp link with the message ready", () => {
    const view = cardView(card(), {
      language: "en",
      origin: `${ORIGIN}/`,
      whatsappMessage: (url) => `Salam, I heard your Voice card: ${url}`,
    });
    expect(view.cardUrl).toBe(`${ORIGIN}/card/${ID}`);
    expect(view.whatsappUrl).toBe(
      `https://wa.me/971501234567?text=${encodeURIComponent(`Salam, I heard your Voice card: ${ORIGIN}/card/${ID}`)}`,
    );
    expect(cardView(card({ whatsapp: null }), { language: "en", origin: ORIGIN }).whatsappUrl).toBeNull();
    expect(cardView(card(), { language: "en", origin: ORIGIN }).whatsappUrl).toBe(
      "https://wa.me/971501234567",
    );
  });

  it("labels an example card with its computer voice and the day its captions were saved", () => {
    const example = exampleCard("example-heritage-2", null) as PublicCard;
    const view = cardView(example, { language: "en", origin: ORIGIN });
    expect(view.example).toBe(true);
    expect(view.voice).toContain("Azure");
    expect(view.captionsSavedOn).toBe("2026-12-13");
    expect(view.modelId).toBe("parthbtw/rawi-emirati-asr");
    expect(view.whatsappUrl).toBeNull();
    expect(view.terms.map((term) => term.id)).toEqual(["bisht", "saloona", "kanaad"]);
    expect(cardView(card(), { language: "en", origin: ORIGIN }).captionsSavedOn).toBeNull();
  });

  it("refuses a site address that is not a web address", () => {
    expect(() => cardUrl("javascript:alert(1)", ID)).toThrow();
    expect(() => cardUrl("not a url", ID)).toThrow();
    expect(cardUrl("http://localhost:3000", "example-heritage-2")).toBe(
      "http://localhost:3000/card/example-heritage-2",
    );
    expect(cardPath("a b")).toBe("/card/a%20b");
  });

  it("names a card's shared element the way the design gallery does", () => {
    expect(cardMorphName(ID)).toBe(`card-${ID}`);
    expect(cardMorphName("example-heritage-2")).toBe("card-example-heritage-2");
  });
});

describe("following the playback", () => {
  const view = cardView(card(), { language: "en", origin: ORIGIN });

  it("finds the line being spoken, and none between lines", () => {
    expect(lineAt(view.lines, 0.29)).toBeNull();
    expect(lineAt(view.lines, 0.3)?.id).toBe(0);
    expect(lineAt(view.lines, 1.5)).toBeNull();
    expect(lineAt(view.lines, 2.7)?.id).toBe(1);
    expect(lineAt(view.lines, 2.8)).toBeNull();
  });

  it("names each line once as the playback passes its end", () => {
    expect(linesEndedBetween(view.lines, 0, 1.4)).toEqual([]);
    expect(linesEndedBetween(view.lines, 1.4, 1.5).map((line) => line.id)).toEqual([0]);
    expect(linesEndedBetween(view.lines, 1.5, 2.0)).toEqual([]);
    expect(linesEndedBetween(view.lines, 0, 3).map((line) => line.id)).toEqual([0, 1]);
    // Seeking back finds nothing.
    expect(linesEndedBetween(view.lines, 2.9, 1.0)).toEqual([]);
  });
});

describe("card info", () => {
  it("shows the card's whole address without https://, for a row that ends in an ellipsis", () => {
    expect(cardAddress(`${ORIGIN}/card/${ID}`)).toBe(`rawi-captions.vercel.app/card/${ID}`);
    expect(cardAddress(`${ORIGIN}/card/example-heritage-2`)).toBe("rawi-captions.vercel.app/card/example-heritage-2");
    expect(cardAddress("http://127.0.0.1:3100/card/short")).toBe("127.0.0.1:3100/card/short");
  });

  it("writes a WhatsApp number with a plus, and a UAE mobile in its usual groups", () => {
    expect(displayWhatsAppNumber("971501234567")).toBe("+971 50 123 4567");
    expect(displayWhatsAppNumber("447700900123")).toBe("+447700900123");
    expect(displayWhatsAppNumber("97121234567")).toBe("+97121234567");
  });
});
