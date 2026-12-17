import arabicFile from "@rawi/glossary/explanations-ar";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardScreen } from "@/app/card/[id]/CardScreen";
import { WordSheet as MajlisWordSheet } from "@/app/majlis/_components/WordSheet";
import { CaptionsAbout } from "@/components/app/CaptionsAbout";
import { ClipScreen } from "@/components/app/ClipScreen";
import { WordInfo } from "@/components/app/WordInfo";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import { SOURCE_NOTES, sourceNoteAr } from "@/lib/clip/samples";
import { GLOSSARY_TERMS, termById } from "@/lib/glossary/terms";
import { wordNote, wordTexts } from "@/lib/passport/arabic";
import { flatPattern } from "@/lib/voicecard/pattern";
import type { PublicCard } from "@/lib/voicecard/types";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: router.push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const ARABIC = new Map(arabicFile.entries.map((entry) => [entry.id, entry]));

function arabicOf(id: string) {
  const entry = ARABIC.get(id);
  if (entry === undefined) throw new Error(`no Arabic for ${id}`);
  return entry;
}

function inLanguage(lang: "en" | "ar", ui: React.ReactNode) {
  window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the Arabic of the word explanations", () => {
  it("gives every glossary word its Arabic meaning and link to Al Dhafra in Arabic, marked as machine translated", () => {
    for (const term of GLOSSARY_TERMS) {
      const texts = wordTexts(term, "ar");
      expect(texts).toEqual({
        meaning: arabicOf(term.id).explanation.ar,
        connection: arabicOf(term.id).al_dhafra_connection.ar,
        lang: "ar",
        note: "machine",
      });
    }
  });

  it("keeps the English in English, with no note", () => {
    for (const term of GLOSSARY_TERMS) {
      expect(wordTexts(term, "en")).toEqual({
        meaning: term.explanation_en,
        connection: term.al_dhafra_connection,
        lang: "en",
        note: null,
      });
    }
  });

  it("shows the English in Arabic mode once the English it was translated from has changed", () => {
    const gahwa = termById("gahwa")!;
    for (const changed of [
      { ...gahwa, explanation_en: `${gahwa.explanation_en} More.` },
      { ...gahwa, al_dhafra_connection: `${gahwa.al_dhafra_connection} More.` },
    ]) {
      expect(wordTexts(changed, "ar")).toEqual({
        meaning: changed.explanation_en,
        connection: changed.al_dhafra_connection,
        lang: "en",
        note: "english",
      });
    }
  });

  it("shows the English in Arabic mode for a word that has no Arabic", () => {
    const word = { id: "not-a-glossary-word", explanation_en: "A meaning.", al_dhafra_connection: "A link." };
    expect(wordTexts(word, "ar")).toMatchObject({ meaning: "A meaning.", lang: "en", note: "english" });
  });

  it("words each note in the app's language", () => {
    expect(wordNote("machine", ar)).toBe("ترجمة آلية من الإنجليزية، لم يراجعها متحدث أصلي بعد.");
    expect(wordNote("machine", en)).toBe(en.word.machineArabic);
    expect(wordNote("english", ar)).toBe(ar.word.englishOnly);
    expect(wordNote(null, ar)).toBeNull();
  });

  it("differs from the English in every text", () => {
    for (const entry of arabicFile.entries) {
      expect(entry.explanation.ar).not.toBe(entry.explanation.en);
      expect(entry.al_dhafra_connection.ar).not.toBe(entry.al_dhafra_connection.en);
    }
  });
});

describe("the synthetic speech note in Arabic", () => {
  it("is there for the synthetic clips and not for the Mixat credit", () => {
    expect(sourceNoteAr("synthetic")).toMatch(/^كلام مُركّب بالحاسوب/);
    expect(sourceNoteAr("mixat")).toBeNull();
  });

  it("goes back to English once the English note has changed", () => {
    const before = SOURCE_NOTES.synthetic;
    try {
      SOURCE_NOTES.synthetic = `${before} More.`;
      expect(sourceNoteAr("synthetic")).toBeNull();
    } finally {
      SOURCE_NOTES.synthetic = before;
    }
  });

  it("shows in Arabic under a synthetic story, marked as machine translated", () => {
    inLanguage("ar", <CaptionsAbout modelId="parthbtw/rawi-emirati-asr" speech="synthetic" />);
    const note = screen.getByText((text) => text.startsWith("كلام مُركّب بالحاسوب"));
    expect(note.getAttribute("lang")).toBe("ar");
    expect(note.getAttribute("dir")).toBe("rtl");
    expect(note.textContent).toBe(`${sourceNoteAr("synthetic")} ${ar.word.machineArabic}`);
  });

  it("stays in English in English, and the Mixat credit stays in English in Arabic", () => {
    inLanguage("en", <CaptionsAbout modelId="parthbtw/rawi-emirati-asr" speech="synthetic" />);
    expect(screen.getByText(SOURCE_NOTES.synthetic).getAttribute("lang")).toBe("en");
    cleanup();
    inLanguage("ar", <CaptionsAbout modelId="parthbtw/rawi-emirati-asr" speech="mixat" />);
    const credit = screen.getByText((text) => text.startsWith("From Mixat"));
    expect(credit.getAttribute("lang")).toBe("en");
  });
});

describe("the credits on Clip", () => {
  it("give the synthetic speech note its own Arabic paragraph in Arabic and keep the Mixat credit in English", () => {
    inLanguage("ar", <ClipScreen asrUrl={null} />);
    const note = screen.getByText((text) => text.startsWith("كلام مُركّب بالحاسوب"));
    expect(note.getAttribute("lang")).toBe("ar");
    expect(note.textContent).toBe(`${sourceNoteAr("synthetic")} ${ar.word.machineArabic}`);
    const credit = screen.getByText((text) => text.startsWith("From Mixat"));
    expect(credit.getAttribute("lang")).toBe("en");
    expect(document.body.textContent).not.toContain(SOURCE_NOTES.synthetic);
  });

  it("keep both notes in English in English", () => {
    inLanguage("en", <ClipScreen asrUrl={null} />);
    const credit = screen.getByText((text) => text.startsWith(SOURCE_NOTES.synthetic));
    expect(credit.getAttribute("lang")).toBe("en");
    expect(credit.textContent).toContain(`${SOURCE_NOTES.synthetic} ${SOURCE_NOTES.mixat}`);
    expect(document.body.textContent).not.toContain("كلام مُركّب بالحاسوب");
  });
});

describe("the word sheets in Arabic", () => {
  it("gives the word page's meaning and link to Al Dhafra in Arabic, with the machine translation note", () => {
    const bisht = termById("bisht")!;
    inLanguage("ar", <WordInfo term={bisht} />);
    const card = screen.getByTestId("term-card");
    expect(within(card).getByText(arabicOf("bisht").explanation.ar).getAttribute("lang")).toBe("ar");
    expect(within(card).getByText(arabicOf("bisht").al_dhafra_connection.ar).getAttribute("lang")).toBe("ar");
    expect(within(card).queryByText(bisht.explanation_en)).toBeNull();
    expect(within(card).getByText(ar.word.machineArabic)).toBeTruthy();
    expect(within(card).queryByText(ar.word.englishOnly)).toBeNull();
  });

  it("keeps the word page in English in English, with no note about Arabic", () => {
    const bisht = termById("bisht")!;
    inLanguage("en", <WordInfo term={bisht} />);
    const card = screen.getByTestId("term-card");
    expect(within(card).getByText(bisht.explanation_en)).toBeTruthy();
    expect(within(card).getByText(bisht.al_dhafra_connection)).toBeTruthy();
    expect(within(card).queryByText(en.word.machineArabic)).toBeNull();
    expect(within(card).queryByText(en.word.englishOnly)).toBeNull();
  });

  it("gives a Majlis word in Arabic, right to left, with the machine translation note", () => {
    inLanguage("ar", <MajlisWordSheet termId="gahwa" />);
    const meaning = screen.getByText(arabicOf("gahwa").explanation.ar);
    expect(meaning.getAttribute("lang")).toBe("ar");
    expect(meaning.getAttribute("dir")).toBe("rtl");
    expect(screen.getByText(arabicOf("gahwa").al_dhafra_connection.ar).getAttribute("dir")).toBe("rtl");
    expect(screen.getByText(ar.word.machineArabic)).toBeTruthy();
    expect(screen.queryByText(ar.word.englishOnly)).toBeNull();
  });

  it("keeps a Majlis word in English in English", () => {
    const gahwa = termById("gahwa")!;
    inLanguage("en", <MajlisWordSheet termId="gahwa" />);
    expect(screen.getByText(gahwa.explanation_en).getAttribute("dir")).toBe("ltr");
    expect(screen.queryByText(en.word.machineArabic)).toBeNull();
  });

  it("gives a Voice card's heritage word in Arabic, with the machine translation note", () => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const card: PublicCard = {
      id: "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b",
      example: false,
      voice: null,
      published_at: "2026-12-13T21:30:00Z",
      speaker_name: "Umm Saeed",
      place: "Liwa",
      whatsapp: null,
      model_id: "parthbtw/rawi-emirati-asr",
      duration: 2,
      lines: [
        {
          id: 0,
          start: 0.2,
          end: 1.9,
          text_ar: "أنا من أهل الظفرة",
          edited: false,
          terms: ["al-dhafra"],
          translations: { en: "I am from the people of Al Dhafra" },
        },
      ],
      terms: ["al-dhafra"],
      pattern: flatPattern(),
      audio_url: "https://storage.test/cards/card.wav",
    };
    inLanguage("ar", <CardScreen lookup={{ found: true, card }} origin="https://rawi-captions.vercel.app" />);
    const words = screen.getByRole("heading", { name: ar.voiceCard.heritageWords }).closest("section")!;
    fireEvent.click(within(words).getByRole("button", { name: /الظفرة/ }));
    const sheet = screen.getByRole("dialog", { name: ar.word.info });
    expect(within(sheet).getByText(arabicOf("al-dhafra").explanation.ar).getAttribute("lang")).toBe("ar");
    expect(within(sheet).getByText(ar.word.machineArabic)).toBeTruthy();
    expect(within(sheet).queryByText(ar.word.englishOnly)).toBeNull();
  });
});
