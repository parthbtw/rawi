import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Activity, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardScreen } from "@/app/card/[id]/CardScreen";
import { DeleteCard } from "@/app/card/[id]/delete/DeleteCard";
import { CardMaker } from "@/app/card/new/CardMaker";
import { PrintCards } from "@/app/cards/print/PrintCards";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { CONSENT_VERSION, en, STALL_CONSENT_VERSION } from "@/i18n/strings.en";
import { handOverRecording, hasRecording } from "@/lib/live/handoff";
import { CURRENT_CONSENT_VERSION, CURRENT_STALL_CONSENT_VERSION } from "@/lib/voicecard/consent";
import { exampleCard } from "@/lib/voicecard/examples";
import { fill } from "@/lib/voicecard/format";
import { MAX_LINE_CHARS } from "@/lib/voicecard/limits";
import { OWNED_CARDS_KEY, ownedCards } from "@/lib/voicecard/owned";
import { flatPattern } from "@/lib/voicecard/pattern";
import { makeQrCode } from "@/lib/voicecard/qr";
import type { CreateCardResponse, PublicCard } from "@/lib/voicecard/types";
import { encodeWav } from "@/lib/voicecard/wav";

// The Voice card screens in a test browser: what a visitor, an owner and a
// maker see, and that nothing about the person reaches the card server
// before they agree.

// A stand-in for the live captions engine, so the maker can be driven
// without a microphone. Start listens, Stop ends with two lines and two
// seconds of quiet audio.
const fakeLive = vi.hoisted(() => {
  type Snapshot = {
    state: string;
    activity: string;
    error: string | null;
    lines: { id: number; piece: number; start: number; end: number; text: string; arrivedAt: number }[];
    modelId: string | null;
    needsTap: boolean;
  };
  const listeners = new Set<() => void>();
  let snapshot: Snapshot;
  let recording: Blob | null = null;
  let elapsed = 2;
  const set = (next: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  };
  const reset = () => {
    snapshot = { state: "idle", activity: "idle", error: null, lines: [], modelId: null, needsTap: false };
    recording = null;
    elapsed = 2;
  };
  reset();
  const captioner = {
    starts: 0,
    warmUp: () => {},
    start: async () => {
      captioner.starts++;
      set({ state: "listening", lines: [] });
    },
    stop: async () => {
      captioner.stops++;
      set({
        state: "stopped",
        modelId: "parthbtw/rawi-emirati-asr",
        lines: [
          { id: 0, piece: 0, start: 0.2, end: 0.9, text: "السلام عليكم", arrivedAt: 0 },
          { id: 1, piece: 0, start: 1, end: 1.9, text: "أنا من أهل الظفرة", arrivedAt: 0 },
        ],
      });
    },
    stops: 0,
    getRecording: () => recording,
    getElapsed: () => elapsed,
  };
  return {
    captioner,
    reset,
    set,
    setRecording: (blob: Blob | null) => {
      recording = blob;
    },
    setElapsed: (seconds: number) => {
      elapsed = seconds;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => snapshot,
  };
});

vi.mock("@/lib/live", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live")>()),
  useLiveCaptioner: () => fakeLive.captioner,
  useLiveSnapshot: () => useSyncExternalStore(fakeLive.subscribe, fakeLive.get, fakeLive.get),
  useLoudness: () => {},
  savedCaptionsTransport: () => ({}),
}));

// The QR codes are drawn as before; the tests only see what they hold.
vi.mock("@/lib/voicecard/qr", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/voicecard/qr")>();
  return { ...real, makeQrCode: vi.fn(real.makeQrCode) };
});

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: router.push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const ID = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
const ID2 = "7d2c9e10-4b3a-4f6e-9c8d-1a2b3c4d5e6f";
const ID3 = "5e8f1a2b-3c4d-4e6f-8a7b-9c0d1e2f3a4b";
const TOKEN = "A".repeat(43);
const ORIGIN = "https://rawi-captions.vercel.app";

const PERSON: PublicCard = {
  id: ID,
  example: false,
  voice: null,
  published_at: "2026-12-13T21:30:00Z",
  speaker_name: "Umm Saeed",
  place: "Liwa",
  whatsapp: "971501234567",
  model_id: "parthbtw/rawi-emirati-asr",
  duration: 2,
  lines: [
    { id: 0, start: 0.2, end: 0.9, text_ar: "السلام عليكم", edited: true, terms: [], translations: { en: "Peace be upon you" } },
    {
      id: 1,
      start: 1,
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

const EXAMPLE: PublicCard = {
  ...PERSON,
  id: "example-heritage-2",
  example: true,
  voice: "Azure ar-AE-FatimaNeural",
  speaker_name: "Example",
  place: null,
  whatsapp: null,
};

// A second card made on the same phone, for the card row.
const PERSON2: PublicCard = {
  ...PERSON,
  id: ID2,
  speaker_name: "Saeed",
  place: "Madinat Zayed",
  whatsapp: null,
  lines: [{ id: 0, start: 0.1, end: 1.5, text_ar: "هذي قصة ثانية", edited: false, terms: [], translations: { en: "This is another story" } }],
  terms: [],
};

// A stall card: the business name stands where a person's name would.
const STALL: PublicCard = {
  ...PERSON,
  id: ID3,
  kind: "stall",
  speaker_name: "Test date stall",
  offer: "Fresh dates and date syrup",
  place: "Liwa",
  whatsapp: "971501234567",
};

// The built in example stall card, a made up stall with a computer voice.
const EXAMPLE_STALL = exampleCard("example-stall-dates", null) as PublicCard;

function owns(...cards: PublicCard[]) {
  window.localStorage.setItem(
    OWNED_CARDS_KEY,
    JSON.stringify(
      cards.map((card) => ({
        id: card.id,
        ownerToken: TOKEN,
        speakerName: card.speaker_name,
        createdAt: "2026-12-13T21:30:00Z",
        place: card.place,
        pattern: card.pattern,
      })),
    ),
  );
}

function inLanguage(lang: "en" | "ar", ui: React.ReactNode) {
  window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

beforeEach(() => {
  // The maker scrolls to the top on each step; the test browser has no scrolling.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  // The test browser plays no audio.
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  window.localStorage.clear();
  window.history.replaceState(null, "", "/card/test");
  fakeLive.reset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("consent text", () => {
  it("has the same version in the interface text and in what cards store", () => {
    expect(String(CONSENT_VERSION)).toBe(CURRENT_CONSENT_VERSION);
  });

  it("makes the same points in English and Arabic", () => {
    expect(Object.keys(ar.voiceCard.consentPoints)).toEqual(Object.keys(en.voiceCard.consentPoints));
    expect(Object.keys(ar.voiceCard.stallConsentPoints)).toEqual(Object.keys(en.voiceCard.stallConsentPoints));
  });

  it("keeps every point of a Voice card's consent for a stall card, and adds what is different", () => {
    expect(STALL_CONSENT_VERSION).toBe(CURRENT_STALL_CONSENT_VERSION);
    const stallPoints = Object.keys(en.voiceCard.stallConsentPoints);
    for (const point of Object.keys(en.voiceCard.consentPoints)) expect(stallPoints).toContain(point);
    expect(stallPoints).toEqual(expect.arrayContaining(["sharedAndPrinted", "whatsappPublic", "deleteLink"]));
  });
});

describe("the card page", () => {
  it("shows the voice's lines, the heritage words and a WhatsApp message with the card's link", () => {
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    expect(screen.getAllByText("Umm Saeed").length).toBeGreaterThan(0);
    // Caption lines are split into words for the marks, so read the page's text.
    expect(document.body.textContent).toContain("السلام عليكم");
    expect(document.body.textContent).toContain("أنا من أهل الظفرة");
    expect(screen.getByText("Peace be upon you")).toBeTruthy();
    expect(screen.getByText(en.voiceCard.machineTranslation)).toBeTruthy();
    expect(screen.getByText(en.voiceCard.edited)).toBeTruthy();
    expect(screen.getByRole("heading", { name: en.voiceCard.heritageWords })).toBeTruthy();
    const whatsapp = screen.getByRole("link", { name: en.voiceCard.messageOnWhatsapp });
    const href = whatsapp.getAttribute("href") ?? "";
    expect(href.startsWith("https://wa.me/971501234567?text=")).toBe(true);
    expect(decodeURIComponent(href)).toContain(`${ORIGIN}/card/${ID}`);
  });

  it("lists the card info with copy buttons for the number and the link", () => {
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    expect(screen.getByRole("heading", { name: en.voiceCard.cardInfo })).toBeTruthy();
    expect(screen.getByText("Liwa", { selector: "dd" })).toBeTruthy();
    expect(screen.getByText("+971 50 123 4567")).toBeTruthy();
    // The link stays on one line that ends in an ellipsis, and shows in full on hover.
    const link = screen.getByText(`rawi-captions.vercel.app/card/${ID}`);
    expect(link.getAttribute("title")).toBe(`rawi-captions.vercel.app/card/${ID}`);
    expect(screen.getByRole("button", { name: `${en.common.copy}: ${en.voiceCard.infoWhatsapp}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `${en.common.copy}: ${en.voiceCard.infoLink}` })).toBeTruthy();
    // The big number is the length of the recording until it plays.
    expect(screen.getByText("0:00 of 0:02")).toBeTruthy();
  });

  it("gives each line's play button a target of at least 44 points", () => {
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    const buttons = screen.getAllByRole("button", { name: /^Play from / });
    expect(buttons.length).toBe(PERSON.lines.length);
    expect(buttons[0].getAttribute("aria-label")).toBe(fill(en.player.playFrom, { time: "0:00" }));
    expect(buttons[0].textContent).toBe("0:00");

    const css = readFileSync(join(__dirname, "..", "..", "app/card/[id]/CardScreen.module.css"), "utf8");
    const rule = /(?:^|\n)\.from \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/min-width: var\(--size-hit-min\);/);
    expect(rule).toMatch(/min-height: var\(--size-hit-min\);/);
    const tokens = readFileSync(join(__dirname, "..", "..", "app/design-tokens.css"), "utf8");
    expect(tokens).toMatch(/--size-hit-min: 44px;/);
  });

  it("never shows two lines with the same time, so lines that start in the same second get tenths", () => {
    const close: PublicCard = {
      ...PERSON,
      duration: 4,
      lines: [
        { ...PERSON.lines[0], id: 0, start: 0.2, end: 0.9 },
        { ...PERSON.lines[1], id: 1, start: 1, end: 1.5 },
        { ...PERSON.lines[1], id: 2, start: 1.6, end: 2.9, terms: [] },
        { ...PERSON.lines[1], id: 3, start: 3.1, end: 3.9, terms: [] },
      ],
    };
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      inLanguage(lang, <CardScreen lookup={{ found: true, card: close }} origin={ORIGIN} />);
      const buttons = screen.getAllByRole("button", { name: new RegExp(`^${t.player.playFrom.split("{time}")[0]}`) });
      expect(buttons.map((button) => button.textContent)).toEqual(["0:00", "0:01.0", "0:01.6", "0:03"]);
      expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(
        ["0:00", "0:01.0", "0:01.6", "0:03"].map((time) => fill(t.player.playFrom, { time })),
      );
      cleanup();
    }
  });

  it("keeps the owner's print and delete links behind the more button, on the phone that made the card", () => {
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    fireEvent.click(screen.getByRole("button", { name: en.pill.more }));
    expect(screen.getByRole("button", { name: en.common.share })).toBeTruthy();
    // A visitor gets no owner links.
    expect(screen.queryByRole("link", { name: en.voiceCard.deleteButton })).toBeNull();
    cleanup();

    owns(PERSON);
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    fireEvent.click(screen.getByRole("button", { name: en.pill.more }));
    expect(screen.getByRole("link", { name: en.voiceCard.deleteButton }).getAttribute("href")).toBe(
      `/card/${ID}/delete#${TOKEN}`,
    );
    expect(screen.getByRole("link", { name: en.voiceCard.printCards }).getAttribute("href")).toBe(
      `/cards/print?ids=${ID}`,
    );
  });

  it("opens among this phone's cards, moves to the next one in place and offers a new card", async () => {
    owns(PERSON2, PERSON);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(PERSON2), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    const row = screen.getByRole("group", { name: en.home.voiceCards });
    // The newer card comes first, so the open card is the second of two,
    // and the other card's face is drawn from what this phone kept.
    expect(within(row).getByText("2 of 2")).toBeTruthy();
    expect(within(row).getAllByText("Saeed").length).toBeGreaterThan(0);

    fireEvent.keyDown(row, { key: "ArrowLeft" });
    expect(await screen.findByText("This is another story")).toBeTruthy();
    expect(window.location.pathname).toBe(`/card/${ID2}`);
    expect(fetchMock).toHaveBeenCalledWith(`/api/cards/${ID2}`, { cache: "no-store" });
    expect(within(row).getByText("1 of 2")).toBeTruthy();
    expect(screen.queryByText("Peace be upon you")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: en.home.addVoiceCard }));
    expect(router.push).toHaveBeenCalledWith("/card/new");
  });

  it("forgets a card of this phone that was deleted elsewhere and goes back to its neighbour", async () => {
    owns(PERSON2, PERSON);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "not_found" } }), { status: 404 })));
    inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    fireEvent.keyDown(screen.getByRole("group", { name: en.home.voiceCards }), { key: "ArrowLeft" });
    expect(await screen.findByText(en.voiceCard.notFound)).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe(`/card/${ID}`));
    expect(ownedCards(window.localStorage).map((card) => card.id)).toEqual([ID]);
    expect(screen.getByText("Peace be upon you")).toBeTruthy();
    expect(screen.getByRole("group", { name: en.home.voiceCard })).toBeTruthy();
  });

  it("labels an example card as a computer voice and offers no WhatsApp", () => {
    inLanguage("ar", <CardScreen lookup={{ found: true, card: EXAMPLE }} origin={ORIGIN} />);
    expect(screen.getAllByText(ar.common.exampleComputerVoice).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: ar.voiceCard.messageOnWhatsapp })).toBeNull();
    // The card info names the computer voice that spoke it.
    expect(screen.getByText("Azure ar-AE-FatimaNeural")).toBeTruthy();
    // Arabic readers get no English lines.
    expect(screen.queryByText("Peace be upon you")).toBeNull();
  });

  it("leads a stall card with its Stall label, the business name and what it sells, then the place", () => {
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      inLanguage(lang, <CardScreen lookup={{ found: true, card: STALL }} origin={ORIGIN} />);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
        fill(t.voiceCard.stallHeading, { name: "Test date stall" }),
      );
      // The card: the small label says Stall, not Voice card.
      expect(screen.getByText(t.voiceCard.stallLabel)).toBeTruthy();
      expect(screen.queryByText(t.home.voiceCard)).toBeNull();
      // The card info: the business, what it sells and the place come first.
      const rows = Array.from(document.querySelectorAll("dt")).map((term) => term.textContent);
      expect(rows.slice(0, 4)).toEqual([
        t.voiceCard.infoBusiness,
        t.voiceCard.infoOffer,
        t.voiceCard.place,
        t.voiceCard.infoWhatsapp,
      ]);
      expect(screen.getByText("Fresh dates and date syrup", { selector: "dd" })).toBeTruthy();
      expect(screen.queryByText(t.voiceCard.infoName)).toBeNull();
      // Then the voice's lines, then the WhatsApp button, with the stall's message.
      const whatsapp = screen.getByRole("link", { name: t.voiceCard.messageOnWhatsapp });
      const lines = screen.getByRole("heading", { name: t.player.captions });
      expect(lines.compareDocumentPosition(whatsapp) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(decodeURIComponent(whatsapp.getAttribute("href") ?? "")).toContain(
        fill(t.voiceCard.stallWhatsappMessage, { name: "Test date stall", url: `${ORIGIN}/card/${ID3}` }),
      );
      cleanup();
    }
  });

  it("offers the owner of a stall card its poster to print, and the same delete link", () => {
    owns(STALL);
    inLanguage("en", <CardScreen lookup={{ found: true, card: STALL }} origin={ORIGIN} />);
    fireEvent.click(screen.getByRole("button", { name: en.pill.more }));
    expect(screen.getByRole("link", { name: en.voiceCard.printPoster }).getAttribute("href")).toBe(
      `/cards/print?ids=${ID3}`,
    );
    expect(screen.queryByRole("link", { name: en.voiceCard.printCards })).toBeNull();
    expect(screen.getByRole("link", { name: en.voiceCard.deleteButton }).getAttribute("href")).toBe(
      `/card/${ID3}/delete#${TOKEN}`,
    );
  });

  it("labels the example stall card as made up, in the visitor's language, and lets anyone print its poster", () => {
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      inLanguage(lang, <CardScreen lookup={{ found: true, card: EXAMPLE_STALL }} origin={ORIGIN} />);
      expect(screen.getByText(t.voiceCard.exampleStallNotice)).toBeTruthy();
      expect(screen.getByText(t.voiceCard.stallLabel)).toBeTruthy();
      expect(screen.getAllByText(t.common.exampleComputerVoice).length).toBeGreaterThan(0);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
        fill(t.voiceCard.stallHeading, { name: t.voiceCard.exampleStall.name }),
      );
      const rows = Array.from(document.querySelectorAll("dt")).map((term) => term.textContent);
      expect(rows).toEqual([
        t.voiceCard.infoBusiness,
        t.voiceCard.infoOffer,
        t.voiceCard.place,
        t.voiceCard.infoVoice,
        t.voiceCard.infoLink,
      ]);
      expect(screen.getByText(t.voiceCard.exampleStall.offer, { selector: "dd" })).toBeTruthy();
      expect(screen.getByText(t.voiceCard.exampleStall.place, { selector: "dd" })).toBeTruthy();
      // No model wrote these captions, and the page says what they are.
      expect(screen.getByText(t.voiceCard.exampleStallCaptions)).toBeTruthy();
      expect(document.body.textContent).not.toContain("script,");
      // Its English lines were written by hand, so no line says machine translation.
      if (lang === "en") expect(screen.getByText("Hello and welcome to our stall in Liwa.")).toBeTruthy();
      expect(screen.queryByText(t.voiceCard.machineTranslation)).toBeNull();
      // A made up stall has no number to message.
      expect(screen.queryByRole("link", { name: t.voiceCard.messageOnWhatsapp })).toBeNull();
      // A visitor can print its poster, never delete it.
      fireEvent.click(screen.getByRole("button", { name: t.pill.more }));
      expect(screen.getByRole("link", { name: t.voiceCard.printPoster }).getAttribute("href")).toBe(
        "/cards/print?ids=example-stall-dates",
      );
      expect(screen.queryByRole("link", { name: t.voiceCard.deleteButton })).toBeNull();
      cleanup();
    }
  });

  it("says so when there is no card", () => {
    inLanguage("ar", <CardScreen lookup={{ found: false, reason: "not_found" }} origin={ORIGIN} />);
    expect(screen.getByText(ar.voiceCard.notFound)).toBeTruthy();
  });

  it("has one page heading that names the open card, for screen readers", () => {
    const person = inLanguage("en", <CardScreen lookup={{ found: true, card: PERSON }} origin={ORIGIN} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe(en.homeScreen.voiceCardLabel.replace("{name}", "Umm Saeed"));
    expect(heading.className).toBe("sr-only");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The whole screen is the page's main landmark: the heading, the top
    // buttons, the card and its info.
    const main = screen.getByRole("main");
    expect(main.contains(heading)).toBe(true);
    expect(main.contains(screen.getByRole("link", { name: en.nav.home }))).toBe(true);
    expect(main.contains(screen.getByRole("heading", { name: en.voiceCard.cardInfo }))).toBe(true);
    person.unmount();

    const example = inLanguage("ar", <CardScreen lookup={{ found: true, card: EXAMPLE }} origin={ORIGIN} />);
    const exampleName = (ar.sampleTitles as Record<string, string>)["heritage-2"] ?? ar.common.example;
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      ar.homeScreen.voiceCardLabel.replace("{name}", exampleName),
    );
    example.unmount();

    inLanguage("ar", <CardScreen lookup={{ found: false, reason: "not_found" }} origin={ORIGIN} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(ar.home.voiceCard);
  });
});

describe("the print page", () => {
  it("fills a sheet with four copies of one card, each with its QR code", () => {
    inLanguage("en", <PrintCards cards={[PERSON]} asked={1} unavailable={false} origin={ORIGIN} />);
    expect(screen.getAllByRole("article")).toHaveLength(4);
    expect(screen.getAllByRole("img", { name: en.voiceCard.scanToListen })).toHaveLength(4);
  });

  it("prints several cards once each and marks examples", () => {
    inLanguage("en", <PrintCards cards={[PERSON, EXAMPLE]} asked={2} unavailable={false} origin={ORIGIN} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText(en.common.exampleComputerVoice)).toBeTruthy();
  });

  it("lists the cards made on this phone when no card is named", () => {
    window.localStorage.setItem(
      OWNED_CARDS_KEY,
      JSON.stringify([{ id: ID, ownerToken: TOKEN, speakerName: "أم سعيد", createdAt: "2026-12-13T21:30:00Z" }]),
    );
    inLanguage("en", <PrintCards cards={[]} asked={0} unavailable={false} origin={ORIGIN} />);
    expect(screen.getByRole("link", { name: /أم سعيد/ }).getAttribute("href")).toBe(`/cards/print?ids=${ID}`);
  });

  it("says so when the named cards are gone", () => {
    inLanguage("en", <PrintCards cards={[]} asked={2} unavailable={false} origin={ORIGIN} />);
    expect(screen.getByText(en.voiceCard.notFound)).toBeTruthy();
  });

  it("prints a stall card as one poster, in English and Arabic on the same sheet", () => {
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      vi.mocked(makeQrCode).mockClear();
      inLanguage(lang, <PrintCards cards={[STALL]} asked={1} unavailable={false} origin={ORIGIN} />);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.voiceCard.posterTitle);
      expect(screen.getByText(t.voiceCard.posterHint)).toBeTruthy();
      expect(screen.getByRole("button", { name: t.voiceCard.printPoster })).toBeTruthy();
      // No cards to cut out: one poster.
      expect(screen.queryAllByRole("article")).toHaveLength(0);
      const poster = within(
        screen.getByRole("region", { name: fill(t.voiceCard.stallHeading, { name: "Test date stall" }) }),
      );
      expect(poster.getByText("Test date stall")).toBeTruthy();
      expect(poster.getByText("Fresh dates and date syrup")).toBeTruthy();
      expect(poster.getByText("Liwa")).toBeTruthy();
      // The same sheet whatever the app's language.
      expect(poster.getByText(en.voiceCard.posterScan).getAttribute("lang")).toBe("en");
      expect(poster.getByText(ar.voiceCard.posterScan).getAttribute("lang")).toBe("ar");
      expect(poster.getByText(en.app.name)).toBeTruthy();
      expect(poster.getByText(ar.app.name)).toBeTruthy();
      // One QR code, to the card with no language in it, so the card opens
      // in the language of the phone that scans it.
      expect(poster.getAllByRole("img", { name: t.voiceCard.posterScan })).toHaveLength(1);
      expect(vi.mocked(makeQrCode).mock.calls.map((call) => call[0])).toEqual([`${ORIGIN}/card/${ID3}`]);
      cleanup();
    }
  });

  it("says on the example stall card's poster, in both languages, that it is not a real business", () => {
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      inLanguage(lang, <PrintCards cards={[EXAMPLE_STALL]} asked={1} unavailable={false} origin={ORIGIN} />);
      const poster = within(
        screen.getByRole("region", { name: fill(t.voiceCard.stallHeading, { name: t.voiceCard.exampleStall.name }) }),
      );
      expect(poster.getByText(t.voiceCard.exampleStall.name)).toBeTruthy();
      expect(poster.getByText(t.voiceCard.exampleStall.offer)).toBeTruthy();
      expect(poster.getByText(en.voiceCard.exampleStallNotice).getAttribute("lang")).toBe("en");
      expect(poster.getByText(ar.voiceCard.exampleStallNotice).getAttribute("lang")).toBe("ar");
      cleanup();
    }
  });

  it("prints person cards on card sheets and each stall card on a poster of its own", () => {
    inLanguage("en", <PrintCards cards={[PERSON, STALL]} asked={2} unavailable={false} origin={ORIGIN} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en.voiceCard.printTitle);
    // One person card fills its sheet with four copies.
    expect(screen.getAllByRole("article")).toHaveLength(4);
    expect(
      screen.getAllByRole("region", { name: fill(en.voiceCard.stallHeading, { name: "Test date stall" }) }),
    ).toHaveLength(1);
  });

  it("keeps the poster on paper: 180 by 250 mm, black on white, one poster to a page", () => {
    const css = readFileSync(join(__dirname, "..", "..", "app/cards/print/StallPoster.module.css"), "utf8");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toMatch(/width: 180mm;/);
    expect(print).toMatch(/height: 250mm;/);
    expect(print).toMatch(/break-after: page;/);
    // No colour but black and white on the sheet, apart from the QR code's navy.
    const colours = css.match(/(?:#[0-9a-f]{3,8}\b|rgb\([^)]*\)|var\(--color-[a-z-]+\))/gi) ?? [];
    expect([...new Set(colours)].sort()).toEqual(
      ["rgb(0 0 0 / 0.08)", "var(--color-black)", "var(--color-outline)", "var(--color-white)"].sort(),
    );
  });
});

describe("the private delete page", () => {
  it("deletes with the token from the link, then forgets the card and the token", async () => {
    window.localStorage.setItem(
      OWNED_CARDS_KEY,
      JSON.stringify([{ id: ID, ownerToken: TOKEN, speakerName: "Umm Saeed", createdAt: "2026-12-13T21:30:00Z" }]),
    );
    window.history.replaceState(null, "", `/card/${ID}/delete#${TOKEN}`);
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    inLanguage("en", <DeleteCard id={ID} lookup={{ found: true, card: PERSON }} />);
    fireEvent.click(await screen.findByRole("button", { name: en.voiceCard.deleteButton }));
    expect(await screen.findByText(en.voiceCard.deleted)).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/cards/${ID}`);
    expect(init.method).toBe("DELETE");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(ownedCards(window.localStorage)).toEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("does not offer to delete without a token", async () => {
    window.history.replaceState(null, "", `/card/${ID}/delete`);
    inLanguage("en", <DeleteCard id={ID} lookup={{ found: true, card: PERSON }} />);
    expect(await screen.findByText(en.voiceCard.deleteLinkBroken)).toBeTruthy();
  });

  it("does not take the token this phone kept for another card", async () => {
    owns(PERSON2);
    window.history.replaceState(null, "", `/card/${ID}/delete`);
    inLanguage("en", <DeleteCard id={ID} lookup={{ found: true, card: PERSON }} />);
    expect(await screen.findByText(en.voiceCard.deleteLinkBroken)).toBeTruthy();
    expect(screen.queryByRole("button", { name: en.voiceCard.deleteButton })).toBeNull();
  });

  // When a new version of Rawi goes live while the card page is open, Next.js
  // loads the delete page again without the part of the address after #.
  it("deletes with the token this phone kept when the address lost it", async () => {
    owns(PERSON);
    window.history.replaceState(null, "", `/card/${ID}/delete`);
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    inLanguage("ar", <DeleteCard id={ID} lookup={{ found: true, card: PERSON }} />);
    expect(await screen.findByRole("heading", { name: ar.voiceCard.deleteTitle })).toBeTruthy();
    expect(screen.queryByText(ar.voiceCard.deleteLinkBroken)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: ar.voiceCard.deleteButton }));
    expect(await screen.findByText(ar.voiceCard.deleted)).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/cards/${ID}`);
    expect(init.method).toBe("DELETE");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(ownedCards(window.localStorage)).toEqual([]);
  });

  it("goes by the token in the link when the phone kept one too", async () => {
    owns(PERSON);
    const linkToken = "B".repeat(43);
    window.history.replaceState(null, "", `/card/${ID}/delete#${linkToken}`);
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    inLanguage("en", <DeleteCard id={ID} lookup={{ found: true, card: PERSON }} />);
    fireEvent.click(await screen.findByRole("button", { name: en.voiceCard.deleteButton }));
    expect(await screen.findByText(en.voiceCard.deleted)).toBeTruthy();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${linkToken}`);
  });
});

describe("making a card", () => {
  const CREATED: CreateCardResponse = {
    id: ID,
    owner_token: TOKEN,
    upload: { url: `https://storage.test/upload/${ID}.wav?token=t`, method: "PUT", content_type: "audio/wav" },
    delete_path: `/card/${ID}/delete#${TOKEN}`,
  };

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  it("records, fixes a line, asks for the details and consent, and only then sends anything", async () => {
    const calls: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
        if (method === "POST" && url === "/api/cards") return json(CREATED, 201);
        if (method === "PUT") return new Response("{}", { status: 200 });
        if (url === `/api/cards/${ID}/publish`) return json({ ...PERSON, lines: PERSON.lines });
        return new Response("unexpected", { status: 500 });
      }),
    );
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);

    // Record: the start button starts the engine from the tap.
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.start })[0]);
    expect(fakeLive.captioner.starts).toBe(1);
    await act(async () => {
      await fakeLive.captioner.stop();
    });

    // Check: fix the first line.
    expect(await screen.findByRole("heading", { name: en.voiceCard.checkTitle })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.fixLine })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: en.voiceCard.fixLine }), {
      target: { value: "السلام عليكم ورحمة الله" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.common.close }));
    expect(screen.getByText(en.voiceCard.edited)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.next }));

    // Details: agreeing with nothing filled in shows what to fix.
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.agree }));
    expect(screen.getByText(en.voiceCard.nameMissing)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(en.voiceCard.name));
    for (const point of Object.values(en.voiceCard.consentPoints)) expect(screen.getByText(point)).toBeTruthy();
    expect(calls).toEqual([]);

    fireEvent.change(screen.getByLabelText(en.voiceCard.name), { target: { value: "Umm Saeed" } });
    fireEvent.change(screen.getByLabelText(en.voiceCard.place), { target: { value: "Liwa" } });
    fireEvent.change(screen.getByLabelText(en.voiceCard.whatsapp), { target: { value: "050 123 4567" } });
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.agree }));

    // Publish: one card, one upload, one publish, then the owner's link.
    const open = await screen.findByRole("link", { name: en.voiceCard.openCard });
    expect(open.getAttribute("href")).toBe(`/card/${ID}`);
    expect(calls.map((call) => `${call.method} ${call.url.split("?")[0]}`)).toEqual([
      "POST /api/cards",
      `PUT https://storage.test/upload/${ID}.wav`,
      `POST /api/cards/${ID}/publish`,
    ]);
    const request = calls[0].body as {
      consent: { given: boolean; version: string; language: string };
      speaker_name: string;
      whatsapp: string | null;
      lines: { text_ar: string; model_text_ar: string }[];
    };
    expect(request.consent).toEqual({ given: true, version: CURRENT_CONSENT_VERSION, language: "en" });
    expect(request.speaker_name).toBe("Umm Saeed");
    expect(request.lines[0]).toMatchObject({ text_ar: "السلام عليكم ورحمة الله", model_text_ar: "السلام عليكم" });
    const link = within(screen.getByRole("region", { name: en.voiceCard.privateLinkTitle })).getByText(
      new RegExp(`/card/${ID}/delete#${TOKEN}$`),
    );
    expect(link).toBeTruthy();
    expect(screen.getByRole("link", { name: en.voiceCard.printCards }).getAttribute("href")).toBe(
      `/cards/print?ids=${ID}`,
    );
    // The phone keeps the card's face too, for the card row.
    expect(ownedCards(window.localStorage)).toMatchObject([{ id: ID, place: "Liwa", pattern: PERSON.pattern }]);
  });

  it("makes a stall card: the business name, what it sells and the place, with the stall consent", async () => {
    const calls: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
        if (method === "POST" && url === "/api/cards") {
          return json({ ...CREATED, id: ID3, delete_path: `/card/${ID3}/delete#${TOKEN}` }, 201);
        }
        if (method === "PUT") return new Response("{}", { status: 200 });
        if (url === `/api/cards/${ID3}/publish`) return json(STALL);
        return new Response("unexpected", { status: 500 });
      }),
    );
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);

    // The first choice is a card about the person, as before, until the
    // person picks the stall card.
    const kinds = screen.getByRole("radiogroup", { name: en.voiceCard.kindTitle });
    expect(within(kinds).getByRole("radio", { name: en.voiceCard.kindPerson }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(en.voiceCard.makeIntro)).toBeTruthy();
    fireEvent.click(within(kinds).getByRole("radio", { name: en.voiceCard.kindStall }));
    expect(within(kinds).getByRole("radio", { name: en.voiceCard.kindStall }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(en.voiceCard.stallIntro)).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.start })[0]);
    // The choice is for before recording.
    expect(screen.queryByRole("radiogroup", { name: en.voiceCard.kindTitle })).toBeNull();
    await act(async () => {
      await fakeLive.captioner.stop();
    });
    fireEvent.click(await screen.findByRole("button", { name: en.voiceCard.next }));

    // About: no person's name, and each required field says what is missing.
    expect(screen.getByRole("heading", { name: en.voiceCard.stallDetailsTitle })).toBeTruthy();
    expect(screen.queryByLabelText(en.voiceCard.name)).toBeNull();
    expect(screen.getByLabelText(en.voiceCard.businessName).getAttribute("autocomplete")).toBe("organization");
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.stallAgree }));
    expect(screen.getByText(en.voiceCard.businessNameMissing)).toBeTruthy();
    expect(screen.getByText(en.voiceCard.offerMissing)).toBeTruthy();
    expect(screen.getByText(en.voiceCard.placeMissing)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(en.voiceCard.businessName));
    // The WhatsApp number is suggested, not asked for, and the field says it is public.
    const number = screen.getByLabelText(en.voiceCard.stallWhatsapp);
    expect(number.getAttribute("aria-invalid")).toBeNull();
    const notes = (number.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id));
    expect(notes.map((note) => note?.textContent)).toEqual([en.voiceCard.stallWhatsappHint]);
    for (const point of Object.values(en.voiceCard.stallConsentPoints)) expect(screen.getByText(point)).toBeTruthy();
    expect(calls).toEqual([]);

    fireEvent.change(screen.getByLabelText(en.voiceCard.businessName), { target: { value: "Test date stall" } });
    fireEvent.change(screen.getByLabelText(en.voiceCard.offer), { target: { value: "Fresh dates and date syrup" } });
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.stallAgree }));
    expect(document.activeElement).toBe(screen.getByLabelText(en.voiceCard.place));
    expect(calls).toEqual([]);
    fireEvent.change(screen.getByLabelText(en.voiceCard.place), { target: { value: "Liwa" } });
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.stallAgree }));

    // Publish: the card says it is a stall card and what it sells, under the stall consent.
    const open = await screen.findByRole("link", { name: en.voiceCard.openCard });
    expect(open.getAttribute("href")).toBe(`/card/${ID3}`);
    expect(calls.map((call) => `${call.method} ${call.url.split("?")[0]}`)).toEqual([
      "POST /api/cards",
      `PUT https://storage.test/upload/${ID}.wav`,
      `POST /api/cards/${ID3}/publish`,
    ]);
    expect(calls[0].body).toMatchObject({
      consent: { given: true, version: CURRENT_STALL_CONSENT_VERSION, language: "en" },
      kind: "stall",
      speaker_name: "Test date stall",
      offer: "Fresh dates and date syrup",
      place: "Liwa",
      whatsapp: null,
    });
    expect(screen.getByRole("link", { name: en.voiceCard.printPoster }).getAttribute("href")).toBe(
      `/cards/print?ids=${ID3}`,
    );
    // The phone keeps what the stall sells for the card's face.
    expect(ownedCards(window.localStorage)).toMatchObject([
      { id: ID3, speakerName: "Test date stall", place: "Liwa", offer: "Fresh dates and date syrup" },
    ]);
  });

  it("names a stall card's fields and what is missing in Arabic", async () => {
    const calls = vi.fn(async () => new Response("unexpected", { status: 500 }));
    vi.stubGlobal("fetch", calls);
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    inLanguage("ar", <CardMaker asrUrl={null} savedCaptions />);
    fireEvent.click(screen.getByRole("radio", { name: ar.voiceCard.kindStall }));
    expect(screen.getByText(ar.voiceCard.stallIntro)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: ar.voiceCard.start })[0]);
    await act(async () => {
      await fakeLive.captioner.stop();
    });
    fireEvent.click(await screen.findByRole("button", { name: ar.voiceCard.next }));
    expect(screen.getByRole("heading", { name: ar.voiceCard.stallDetailsTitle })).toBeTruthy();
    for (const label of [ar.voiceCard.businessName, ar.voiceCard.offer, ar.voiceCard.place, ar.voiceCard.stallWhatsapp]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: ar.voiceCard.stallAgree }));
    for (const problem of [ar.voiceCard.businessNameMissing, ar.voiceCard.offerMissing, ar.voiceCard.placeMissing]) {
      expect(screen.getByText(problem)).toBeTruthy();
    }
    for (const point of Object.values(ar.voiceCard.stallConsentPoints)) expect(screen.getByText(point)).toBeTruthy();
    expect(calls).not.toHaveBeenCalled();
  });

  it("shows an emptied line empty, and goes on only once a line keeps its words", async () => {
    const calls = vi.fn(async () => new Response("unexpected", { status: 500 }));
    vi.stubGlobal("fetch", calls);
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.start })[0]);
    await act(async () => {
      await fakeLive.captioner.stop();
    });
    expect(await screen.findByRole("heading", { name: en.voiceCard.checkTitle })).toBeTruthy();
    const next = () => screen.getByRole("button", { name: en.voiceCard.next }) as HTMLButtonElement;
    expect(next().disabled).toBe(false);

    // Empty both lines, one to nothing and one to a space. A line takes no
    // more than a card can hold.
    for (const [index, value] of [
      [0, ""],
      [1, " "],
    ] as const) {
      fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.fixLine })[index]);
      const box = screen.getByRole("textbox", { name: en.voiceCard.fixLine }) as HTMLTextAreaElement;
      expect(box.maxLength).toBe(MAX_LINE_CHARS);
      fireEvent.change(box, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: en.common.close }));
    }
    // An emptied line shows as it goes on the card: empty, not the model's
    // words. With no words left there is nothing to publish.
    expect(document.body.textContent).not.toContain("السلام عليكم");
    expect(document.body.textContent).not.toContain("أنا من أهل الظفرة");
    expect(next().disabled).toBe(true);

    // Words in one line again: the card goes on without the empty line.
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.fixLine })[1]);
    fireEvent.change(screen.getByRole("textbox", { name: en.voiceCard.fixLine }), {
      target: { value: "أنا من أهل الظفرة" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.common.close }));
    expect(next().disabled).toBe(false);
    fireEvent.click(next());
    expect(screen.getByRole("heading", { name: en.voiceCard.detailsTitle })).toBeTruthy();
    expect(calls).not.toHaveBeenCalled();
  });

  it("asks for a nickname or first name, and says by the WhatsApp field that the number is public", async () => {
    // "Your name" right above a number that goes on the public card made the
    // three testers stop and wonder what would be shown.
    expect(en.voiceCard.name).toBe("Nickname or first name, shown on the card");
    expect(en.voiceCard.whatsappHint).toMatch(/^This number is public\./);
    expect(ar.voiceCard.whatsappHint).toMatch(/^هذا الرقم عام\./);

    const calls = vi.fn(async () => new Response("unexpected", { status: 500 }));
    vi.stubGlobal("fetch", calls);
    for (const [lang, t] of [
      ["en", en],
      ["ar", ar],
    ] as const) {
      fakeLive.reset();
      fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
      inLanguage(lang, <CardMaker asrUrl={null} savedCaptions />);
      fireEvent.click(screen.getAllByRole("button", { name: t.voiceCard.start })[0]);
      await act(async () => {
        await fakeLive.captioner.stop();
      });
      fireEvent.click(await screen.findByRole("button", { name: t.voiceCard.next }));
      expect(screen.getByRole("heading", { name: t.voiceCard.detailsTitle })).toBeTruthy();

      // The browser may offer a first name, never a full name.
      expect(screen.getByLabelText(t.voiceCard.name).getAttribute("autocomplete")).toBe("given-name");
      // The note is tied to the number field, so a screen reader reads it there too.
      const number = screen.getByLabelText(t.voiceCard.whatsapp);
      const notes = (number.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id));
      expect(notes.map((note) => note?.textContent)).toEqual([t.voiceCard.whatsappHint]);

      // Agreeing with no name names the field by its new words.
      fireEvent.click(screen.getByRole("button", { name: t.voiceCard.agree }));
      expect(screen.getByText(t.voiceCard.nameMissing)).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByLabelText(t.voiceCard.name));
      cleanup();
    }
    expect(calls).not.toHaveBeenCalled();
  });

  it("finishes publishing while the person is on another screen, and shows the card when they come back", async () => {
    // The publish request waits until the test answers it. Like a browser,
    // it fails at once if the maker gives up on it.
    let answer: (response: Response) => void = () => {};
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push(`${method} ${url.split("?")[0]}`);
        if (method === "POST" && url === "/api/cards") return json(CREATED, 201);
        if (method === "PUT") return new Response("{}", { status: 200 });
        if (url === `/api/cards/${ID}/publish`) {
          return new Promise<Response>((resolve, reject) => {
            answer = resolve;
            init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          });
        }
        return new Response("unexpected", { status: 500 });
      }),
    );
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    window.localStorage.setItem(LANG_STORAGE_KEY, "en");
    const page = (mode: "visible" | "hidden") => (
      <LanguageProvider>
        <Activity mode={mode}>
          <CardMaker asrUrl={null} savedCaptions />
        </Activity>
      </LanguageProvider>
    );
    const { rerender } = render(page("visible"));
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.start })[0]);
    await act(async () => {
      await fakeLive.captioner.stop();
    });
    fireEvent.click(await screen.findByRole("button", { name: en.voiceCard.next }));
    fireEvent.change(screen.getByLabelText(en.voiceCard.name), { target: { value: "Umm Saeed" } });
    fireEvent.change(screen.getByLabelText(en.voiceCard.place), { target: { value: "Liwa" } });
    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.agree }));

    // The card is on its way when the person taps Home. Next.js keeps the
    // maker mounted but hidden, and the server answers meanwhile.
    await waitFor(() => expect(calls).toContain(`POST /api/cards/${ID}/publish`));
    expect(screen.getByRole("link", { name: en.nav.home }).getAttribute("href")).toBe("/home");
    rerender(page("hidden"));
    await act(async () => {
      answer(json({ ...PERSON, lines: PERSON.lines }));
    });

    // Back on the maker: the finished card, kept on the phone too.
    rerender(page("visible"));
    const open = await screen.findByRole("link", { name: en.voiceCard.openCard });
    expect(open.getAttribute("href")).toBe(`/card/${ID}`);
    expect(calls).toEqual([
      "POST /api/cards",
      `PUT https://storage.test/upload/${ID}.wav`,
      `POST /api/cards/${ID}/publish`,
    ]);
    expect(ownedCards(window.localStorage)).toMatchObject([{ id: ID }]);
  });

  it("shows the floating pill only while recording, so it never covers Start", async () => {
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);
    // Before recording: the sheet's own Start button, and no pill.
    expect(screen.queryByRole("navigation", { name: en.pill.navigation })).toBeNull();
    expect(screen.getAllByRole("button", { name: en.voiceCard.start })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: en.voiceCard.start }));
    // While recording: the pill with the time and Stop.
    const pill = screen.getByRole("navigation", { name: en.pill.navigation });
    expect(within(pill).getByRole("button", { name: en.pill.stopRecording })).toBeTruthy();
    await act(async () => {
      await fakeLive.captioner.stop();
    });
    expect(await screen.findByRole("heading", { name: en.voiceCard.checkTitle })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: en.pill.navigation })).toBeNull();
  });

  it("lets the person choose the app language and the length, and stops recording at that length", async () => {
    fakeLive.setRecording(new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }));
    const starts = fakeLive.captioner.starts;
    const stops = fakeLive.captioner.stops;
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);
    expect(screen.getByRole("heading", { level: 1, name: en.voiceCard.makeTitle })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "60 seconds" }).getAttribute("aria-checked")).toBe("true");
    // Each group is named by the title over it.
    expect(screen.getByRole("radiogroup", { name: en.language.appLanguage })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: en.voiceCard.lengthTitle })).toBeTruthy();

    // A person who does not read English finds their language by its own name.
    fireEvent.click(screen.getByRole("radio", { name: "العربية" }));
    expect(await screen.findByRole("heading", { level: 1, name: ar.voiceCard.makeTitle })).toBeTruthy();
    const fifteen = screen.getByRole("radio", { name: "15 ثانية" });
    fireEvent.click(fifteen);
    expect(fifteen.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getAllByRole("button", { name: ar.voiceCard.start })[0]);
    expect(fakeLive.captioner.starts).toBe(starts + 1);
    // While recording, the band holds the pattern as it weaves, and the big
    // language switch is gone: there is nothing to choose mid-recording.
    expect(screen.queryByRole("radio", { name: "15 ثانية" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: ar.language.appLanguage })).toBeNull();
    expect(screen.queryByRole("radio", { name: "English" })).toBeNull();
    expect(screen.getByRole("heading", { name: ar.voiceCard.weaving })).toBeTruthy();
    expect(fakeLive.captioner.stops).toBe(stops);

    fakeLive.setElapsed(15);
    await waitFor(() => expect(fakeLive.captioner.stops).toBe(stops + 1), { timeout: 2000 });
    expect(await screen.findByRole("heading", { name: ar.voiceCard.checkTitle })).toBeTruthy();
  });

  it("brings the language switch back when recording stops before it began, for example when the microphone is refused", async () => {
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);
    expect(screen.getByRole("radiogroup", { name: en.language.appLanguage })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: en.voiceCard.start })[0]);
    expect(screen.queryByRole("radiogroup", { name: en.language.appLanguage })).toBeNull();
    act(() => fakeLive.set({ state: "error", error: "permission_denied" }));
    await waitFor(() => expect(screen.getByText(en.voiceCard.micBlocked)).toBeTruthy());
    expect(screen.getByRole("radiogroup", { name: en.language.appLanguage })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "العربية" })).toBeTruthy();
  });

  it("starts from a recording handed over from Listen, without recording or sending anything", async () => {
    const calls = vi.fn(async () => new Response("unexpected", { status: 500 }));
    vi.stubGlobal("fetch", calls);
    const starts = fakeLive.captioner.starts;
    handOverRecording({
      lines: [
        { id: 4, start: 0.3, end: 1.4, text: "كان أبوي يربي الهجن" },
        { id: 5, start: 1.6, end: 2.8, text: "في الظفرة" },
      ],
      audio: new Blob([encodeWav(new Int16Array(48000), 16000)], { type: "audio/wav" }),
      seconds: 3,
      modelId: "parthbtw/rawi-emirati-asr",
      from: "listen",
    });
    inLanguage("en", <CardMaker asrUrl={null} savedCaptions />);
    // Until the draft is built the maker says it is weaving; the record
    // step never shows.
    expect(screen.getByRole("status").textContent).toContain(en.voiceCard.steps.weaving);
    expect(screen.queryByRole("button", { name: en.voiceCard.start })).toBeNull();
    expect(await screen.findByRole("heading", { name: en.voiceCard.checkTitle })).toBeTruthy();
    expect(screen.queryByText(en.voiceCard.steps.weaving)).toBeNull();
    expect(document.body.textContent).toContain("كان أبوي يربي الهجن");
    expect(document.body.textContent).toContain("في الظفرة");
    expect(hasRecording()).toBe(false);
    expect(fakeLive.captioner.starts).toBe(starts);
    expect(calls).not.toHaveBeenCalled();
  });

  it("shows the weaving sheet at once when a page kept from before shows again with a recording waiting", async () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "en");
    const page = (mode: "visible" | "hidden") => (
      <LanguageProvider>
        <Activity mode={mode}>
          <CardMaker asrUrl={null} savedCaptions />
        </Activity>
      </LanguageProvider>
    );
    const { rerender } = render(page("visible"));
    expect(screen.getAllByRole("button", { name: en.voiceCard.start }).length).toBeGreaterThan(0);
    // The person leaves, records on Home, and comes back to the kept page.
    rerender(page("hidden"));
    handOverRecording({
      lines: [{ id: 1, start: 0.2, end: 1.6, text: "في الظفرة" }],
      audio: new Blob([encodeWav(new Int16Array(32000), 16000)], { type: "audio/wav" }),
      seconds: 2,
      modelId: "parthbtw/rawi-emirati-asr",
      from: "listen",
    });
    rerender(page("visible"));
    expect(screen.queryByRole("button", { name: en.voiceCard.start })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(en.voiceCard.steps.weaving);
    expect(await screen.findByRole("heading", { name: en.voiceCard.checkTitle })).toBeTruthy();
    expect(hasRecording()).toBe(false);
  });

  it("says when the microphone is refused", async () => {
    inLanguage("ar", <CardMaker asrUrl={null} savedCaptions />);
    fireEvent.click(screen.getAllByRole("button", { name: ar.voiceCard.start })[0]);
    act(() => fakeLive.set({ state: "error", error: "permission_denied" }));
    await waitFor(() => expect(screen.getByText(ar.voiceCard.micBlocked)).toBeTruthy());
  });
});

describe("the way home", () => {
  it("takes every Home button on the Voice card screens to Home, not to Welcome", () => {
    const pages: [string, React.ReactNode][] = [
      ["maker", <CardMaker key="maker" asrUrl={null} savedCaptions />],
      ["card", <CardScreen key="card" lookup={{ found: true, card: PERSON }} origin={ORIGIN} />],
      ["no card", <CardScreen key="none" lookup={{ found: false, reason: "not_found" }} origin={ORIGIN} />],
      ["delete", <DeleteCard key="delete" id={ID} lookup={{ found: true, card: PERSON }} />],
      ["print", <PrintCards key="print" cards={[PERSON]} asked={1} unavailable={false} origin={ORIGIN} />],
    ];
    for (const [name, page] of pages) {
      const view = inLanguage("en", page);
      const links = screen.getAllByRole("link", { name: en.nav.home });
      expect(links.length, name).toBeGreaterThan(0);
      for (const link of links) expect(link.getAttribute("href"), name).toBe("/home");
      view.unmount();
    }
  });
});
