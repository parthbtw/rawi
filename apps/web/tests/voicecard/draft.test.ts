// @vitest-environment node
import type { CreateCardRequest } from "@/lib/voicecard/types";
import { describe, expect, it } from "vitest";
import {
  buildDraft,
  checkCreateRequest,
  editedLineIds,
  fixLine,
  type DetailsProblems,
  detailsProblems,
  linesReady,
  toCreateRequest,
  type CardDraft,
} from "@/lib/voicecard/draft";
import { MAX_LINE_CHARS, MAX_TOTAL_CHARS } from "@/lib/voicecard/limits";
import { LiveWeaver } from "@/lib/voicecard/liveWeave";
import {
  OWNED_CARDS_KEY,
  deletePathFor,
  forgetOwnedCard,
  ownedCards,
  rememberOwnedCard,
  tokenFromHash,
} from "@/lib/voicecard/owned";
import { PATTERN_VERSION, type WovenPattern, wovenPattern } from "@/lib/voicecard/pattern";
import { newOwnerToken } from "@/lib/voicecard/token";
import { encodeWav } from "@/lib/voicecard/wav";

function recording(seconds: number, rate = 16000): Int16Array {
  const samples = new Int16Array(Math.round(seconds * rate));
  for (let i = 0; i < samples.length; i++) {
    const time = i / rate;
    const level = time > 0.4 && time < 1.1 ? 9000 : time > 1.6 && time < 2.4 ? 4000 : 30;
    samples[i] = (i % 40 < 20 ? 1 : -1) * level;
  }
  return samples;
}

const wavBlob = (samples: Int16Array, rate = 16000) =>
  new Blob([encodeWav(samples, rate)], { type: "audio/wav" });

const heard = [
  { id: 1, start: 1.5, end: 2.6, text: " الصالونه   غدانا " },
  { id: 0, start: 0.3, end: 1.6, text: "العريس لبس البشت." },
  { id: 2, start: 2.7, end: 2.9, text: "   " },
];

async function draft(): Promise<CardDraft> {
  const result = await buildDraft({ lines: heard, audio: wavBlob(recording(3)), modelId: "m" });
  if (!result.ok) throw new Error(result.problem);
  return result.draft;
}

describe("buildDraft", () => {
  it("weaves the same pattern the server will weave and tidies the lines", async () => {
    const samples = recording(3);
    const result = await buildDraft({ lines: heard, audio: wavBlob(samples), modelId: " model " });
    if (!result.ok) throw new Error(result.problem);
    expect(result.draft.pattern).toEqual(wovenPattern(samples, 16000));
    expect(result.draft.duration).toBe(3);
    expect(result.draft.modelId).toBe("model");
    // In time order, the overlap removed, the empty line left out.
    expect(result.draft.lines).toEqual([
      { id: 0, start: 0.3, end: 1.6, modelText: "العريس لبس البشت.", text: "العريس لبس البشت." },
      { id: 1, start: 1.6, end: 2.6, modelText: "الصالونه غدانا", text: "الصالونه غدانا" },
    ]);
  });

  it("keeps lines inside the recording", async () => {
    const result = await buildDraft({
      lines: [{ id: 0, start: 2.5, end: 9, text: "كلام" }, { id: 1, start: 4, end: 5, text: "بعد" }],
      audio: wavBlob(recording(3)),
      modelId: null,
    });
    if (!result.ok) throw new Error(result.problem);
    expect(result.draft.lines).toEqual([{ id: 0, start: 2.5, end: 3, modelText: "كلام", text: "كلام" }]);
    expect(result.draft.modelId).toBe("unknown");
  });

  it("names what is wrong with a recording it cannot use", async () => {
    const cases: [string, Parameters<typeof buildDraft>[0]][] = [
      ["no_recording", { lines: heard, audio: null, modelId: "m" }],
      ["unreadable", { lines: heard, audio: new Blob(["not audio"]), modelId: "m" }],
      ["wrong_format", { lines: heard, audio: wavBlob(recording(3, 44100), 44100), modelId: "m" }],
      ["too_short", { lines: heard, audio: wavBlob(recording(0.5)), modelId: "m" }],
      ["too_long", { lines: heard, audio: wavBlob(recording(61)), modelId: "m" }],
      ["too_large", { lines: heard, audio: new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]), modelId: "m" }],
      ["no_words", { lines: [{ id: 0, start: 0, end: 1, text: " " }], audio: wavBlob(recording(3)), modelId: "m" }],
    ];
    for (const [problem, input] of cases) {
      expect(await buildDraft(input), problem).toEqual({ ok: false, problem });
    }
  });
});

describe("fixing words and making the request", () => {
  it("marks fixed lines and leaves out lines the person emptied", async () => {
    let card = await draft();
    card = fixLine(card, 1, "الصالونة غدانا");
    expect(editedLineIds(card)).toEqual([1]);
    const request = toCreateRequest(card, {
      kind: "person",
      offer: "",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: " ",
      consentLanguage: "ar",
      agreed: true,
    }) as CreateCardRequest;
    expect(request.consent).toEqual({ given: true, version: "1", language: "ar" });
    expect(request.whatsapp).toBeNull();
    expect(request.lines[1]).toEqual({
      id: 1,
      start: 1.6,
      end: 2.6,
      text_ar: "الصالونة غدانا",
      model_text_ar: "الصالونه غدانا",
    });
    expect(checkCreateRequest(request)).toEqual({ ok: true });

    const emptied = toCreateRequest(fixLine(card, 0, "  "), {
      kind: "person",
      offer: "",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: "050 123 4567",
      consentLanguage: "en",
      agreed: true,
    }) as CreateCardRequest;
    expect(emptied.lines.map((line) => line.id)).toEqual([1]);
    expect(emptied.whatsapp).toBe("050 123 4567");
  });

  it("makes no request until the person has agreed to the consent text", async () => {
    const card = await draft();
    const details = {
      kind: "person" as const,
      offer: "",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: "",
      consentLanguage: "ar" as const,
    };
    expect(toCreateRequest(card, { ...details, agreed: false })).toBeNull();
    expect(toCreateRequest(card, { ...details, agreed: true })?.consent.given).toBe(true);
  });

  it("goes on only with lines the server takes: at least one kept, none too long", async () => {
    const card = await draft();
    const details = {
      kind: "person" as const,
      offer: "",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: "",
      consentLanguage: "ar" as const,
    };
    // The server agrees each time: lines that are ready make a request it takes.
    const ready = (fixed: CardDraft) => {
      const request = toCreateRequest(fixed, { ...details, agreed: true }) as CreateCardRequest;
      expect(checkCreateRequest(request).ok).toBe(linesReady(fixed));
      return linesReady(fixed);
    };
    expect(ready(card)).toBe(true);
    // One line emptied is left out; every line emptied leaves nothing to send.
    expect(ready(fixLine(card, 0, " "))).toBe(true);
    expect(ready(fixLine(fixLine(card, 0, " "), 1, "\n"))).toBe(false);
    // A line as long as the server takes, and one character more.
    expect(ready(fixLine(card, 1, "ب".repeat(MAX_LINE_CHARS)))).toBe(true);
    expect(ready(fixLine(card, 1, "ب".repeat(MAX_LINE_CHARS + 1)))).toBe(false);

    // The card's text as a whole, with lines that are each short enough.
    const perLine = MAX_LINE_CHARS;
    const count = Math.floor(MAX_TOTAL_CHARS / perLine) + 1;
    const many = await buildDraft({
      lines: Array.from({ length: count }, (_, id) => ({ id, start: id * 0.2, end: id * 0.2 + 0.15, text: "ب" })),
      audio: wavBlob(recording(3)),
      modelId: "m",
    });
    if (!many.ok) throw new Error(many.problem);
    let long = many.draft;
    for (const line of long.lines) long = fixLine(long, line.id, "ب".repeat(perLine));
    expect(long.lines).toHaveLength(count);
    expect(count * perLine).toBeGreaterThan(MAX_TOTAL_CHARS);
    expect(ready(long)).toBe(false);
    expect(ready(fixLine(long, count - 1, ""))).toBe((count - 1) * perLine <= MAX_TOTAL_CHARS);
  });

  it("points out each field to fix, with the server's own rules", async () => {
    const card = await draft();
    const cases: [string, string, string, DetailsProblems][] = [
      ["Umm Saeed", "Liwa", "", {}],
      ["Umm Saeed", "Liwa", "050 123 4567", {}],
      ["Umm Saeed", "Liwa", "+971 50 123 4567", {}],
      [" ", "Liwa", "", { name: "missing" }],
      ["Umm Saeed", "", "", { place: "missing" }],
      ["Umm Saeed", "Liwa", "call me", { whatsapp: "invalid" }],
      ["x".repeat(61), "y".repeat(81), "12", { name: "too_long", place: "too_long", whatsapp: "invalid" }],
      ["x".repeat(60), "y".repeat(80), "", {}],
      // Counted in characters: an emoji is two UTF-16 code units.
      ["\u{1F42A}".repeat(60), "\u{1F334}".repeat(80), "", {}],
      ["\u{1F42A}".repeat(61), "\u{1F334}".repeat(81), "", { name: "too_long", place: "too_long" }],
    ];
    for (const [speakerName, place, whatsapp, expected] of cases) {
      const details = {
        kind: "person" as const,
        offer: "",
        speakerName,
        place,
        whatsapp,
        consentLanguage: "ar" as const,
        agreed: true,
      };
      expect(detailsProblems(details), speakerName).toEqual(expected);
      // The server agrees: a form with no problems is a request it takes.
      const request = toCreateRequest(card, details) as CreateCardRequest;
      expect(checkCreateRequest(request).ok, speakerName).toBe(Object.keys(expected).length === 0);
    }
  });

  it("sends a person card as before, without kind or offer", async () => {
    const card = await draft();
    const request = toCreateRequest(card, {
      kind: "person",
      offer: "left from a stall card",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: "",
      consentLanguage: "ar",
      agreed: true,
    }) as CreateCardRequest;
    expect(request.consent.version).toBe("1");
    expect("kind" in request).toBe(false);
    expect("offer" in request).toBe(false);
    expect(checkCreateRequest(request)).toEqual({ ok: true });
  });

  it("sends a stall card with its kind, what it sells and the stall consent text", async () => {
    const card = await draft();
    const request = toCreateRequest(card, {
      kind: "stall",
      offer: "Fresh dates",
      speakerName: "Example date stall",
      place: "Liwa",
      whatsapp: "",
      consentLanguage: "en",
      agreed: true,
    }) as CreateCardRequest;
    expect(request).toMatchObject({
      consent: { given: true, version: "stall-1", language: "en" },
      kind: "stall",
      offer: "Fresh dates",
      speaker_name: "Example date stall",
      whatsapp: null,
    });
    expect(checkCreateRequest(request)).toEqual({ ok: true });
  });

  it("points out what a stall sells, with the server's own rules", async () => {
    const card = await draft();
    const stall = { kind: "stall" as const, speakerName: "Example date stall", place: "Liwa", whatsapp: "" };
    const cases: [string, DetailsProblems][] = [
      ["Fresh dates", {}],
      ["  ", { offer: "missing" }],
      ["d".repeat(80), {}],
      ["d".repeat(81), { offer: "too_long" }],
      ["\u{1F334}".repeat(80), {}],
    ];
    for (const [offer, expected] of cases) {
      const details = { ...stall, offer, consentLanguage: "ar" as const, agreed: true };
      expect(detailsProblems(details), offer).toEqual(expected);
      const request = toCreateRequest(card, details) as CreateCardRequest;
      expect(checkCreateRequest(request).ok, offer).toBe(Object.keys(expected).length === 0);
    }
    // A person card never asks what it sells.
    expect(detailsProblems({ ...stall, kind: "person", offer: "" })).toEqual({});
  });

  it("checks the request with the server's rules before sending it", async () => {
    const card = await draft();
    const noName = toCreateRequest(card, {
      kind: "person",
      offer: "",
      speakerName: " ",
      place: "Liwa",
      whatsapp: "",
      consentLanguage: "en",
      agreed: true,
    }) as CreateCardRequest;
    expect(checkCreateRequest(noName)).toMatchObject({ ok: false, code: "invalid_request" });
    const badNumber = toCreateRequest(card, {
      kind: "person",
      offer: "",
      speakerName: "Umm Saeed",
      place: "Liwa",
      whatsapp: "call me",
      consentLanguage: "en",
      agreed: true,
    }) as CreateCardRequest;
    expect(checkCreateRequest(badNumber)).toMatchObject({ ok: false, code: "invalid_whatsapp" });
  });
});

describe("LiveWeaver", () => {
  it("ends with the pattern of the whole recording, adding only new audio each time", async () => {
    const samples = recording(3);
    let heardSoFar = 0;
    const weaver = new LiveWeaver(() =>
      heardSoFar === 0 ? null : wavBlob(samples.subarray(0, heardSoFar)),
    );
    expect(await weaver.update()).toBeNull();
    const seen = [];
    for (const until of [4000, 13_000, 27_500, 40_000, samples.length]) {
      heardSoFar = until;
      seen.push(await weaver.update());
    }
    expect(seen.at(-1)).toEqual(wovenPattern(samples, 16000));
    expect(seen.every((pattern) => pattern !== null && pattern.columns.length === 60)).toBe(true);
  });

  it("starts again when a new recording begins, and skips audio in another format", async () => {
    let blob: Blob | null = wavBlob(recording(3));
    const weaver = new LiveWeaver(() => blob);
    await weaver.update();
    const fresh = recording(1.5);
    blob = wavBlob(fresh);
    expect(await weaver.update()).toEqual(wovenPattern(fresh, 16000));
    blob = wavBlob(recording(1, 44100), 44100);
    expect(await weaver.update()).toBeNull();
    blob = new Blob(["noise"]);
    expect(await weaver.update()).toBeNull();
  });
});

describe("cards owned on this phone", () => {
  function memoryStorage() {
    const values = new Map<string, string>();
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
  }
  const card = (n: number) => ({
    id: `0b6f3a2e-1c4d-4e5f-8a9b-${String(n).padStart(12, "0")}`,
    ownerToken: newOwnerToken(),
    speakerName: `Speaker ${n}`,
    createdAt: "2026-12-14T10:00:00.000Z",
  });

  it("keeps the newest first, once each, and forgets on request", () => {
    const storage = memoryStorage();
    const [a, b] = [card(1), card(2)];
    expect(rememberOwnedCard(storage, a)).toBe(true);
    rememberOwnedCard(storage, b);
    rememberOwnedCard(storage, a);
    expect(ownedCards(storage).map((owned) => owned.id)).toEqual([a.id, b.id]);
    forgetOwnedCard(storage, a.id);
    expect(ownedCards(storage)).toEqual([b]);
  });

  it("keeps at most 50 and ignores anything it did not write", () => {
    const storage = memoryStorage();
    for (let n = 0; n < 55; n++) rememberOwnedCard(storage, card(n));
    expect(ownedCards(storage)).toHaveLength(50);
    storage.values.set(OWNED_CARDS_KEY, JSON.stringify([{ id: "x" }, card(1), 7]));
    expect(ownedCards(storage).map((owned) => owned.speakerName)).toEqual(["Speaker 1"]);
    storage.values.set(OWNED_CARDS_KEY, "{broken");
    expect(ownedCards(storage)).toEqual([]);
  });

  it("keeps a card's face, and keeps the card and its token when a stored face is unreadable", () => {
    const storage = memoryStorage();
    const pattern: WovenPattern = { version: PATTERN_VERSION, columns: new Array<number>(60).fill(3) };
    const withFace = { ...card(1), place: "Liwa", pattern };
    rememberOwnedCard(storage, withFace);
    expect(ownedCards(storage)).toEqual([withFace]);
    const odd = { ...card(2), place: 7, pattern: { version: 99, columns: [] } };
    storage.values.set(OWNED_CARDS_KEY, JSON.stringify([odd]));
    const [kept] = ownedCards(storage);
    expect(kept).toEqual({ id: odd.id, ownerToken: odd.ownerToken, speakerName: odd.speakerName, createdAt: odd.createdAt });
  });

  it("reports when the browser refuses to store", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(rememberOwnedCard(full, card(1))).toBe(false);
  });

  it("puts the token after the # of the delete link and reads it back", () => {
    const token = newOwnerToken();
    const path = deletePathFor("0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b", token);
    expect(path).toBe(`/card/0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b/delete#${token}`);
    expect(tokenFromHash(new URL(path, "https://rawi.example").hash)).toBe(token);
    expect(tokenFromHash("#short")).toBeNull();
    expect(tokenFromHash("")).toBeNull();
  });
});
