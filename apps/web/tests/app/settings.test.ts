import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { applyTextSize, CAPTION_SCALE, TEXT_SIZE_BOOT_SCRIPT, TEXT_SIZE_KEY, TEXT_SIZES } from "@/lib/app/textSize";
import { READING_LANG_KEY, readReadingLang, readTextSize, useReadingLang, useTextSize } from "@/lib/app/settings";
import { OWNED_CARDS_EVENT, OWNED_CARDS_KEY, parseOwnedCards, useOwnedCards, voiceCardMorphName } from "@/lib/app/voiceCards";

afterEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.textSize;
  document.documentElement.style.removeProperty("--caption-scale");
});

describe("settings kept on the phone", () => {
  it("falls back to English and the normal size", () => {
    expect(readReadingLang()).toBe("en");
    expect(readTextSize()).toBe("normal");
    window.localStorage.setItem(READING_LANG_KEY, "klingon");
    expect(readReadingLang()).toBe("en");
  });

  it("reads a stored reading language and text size", () => {
    window.localStorage.setItem(READING_LANG_KEY, "ur");
    window.localStorage.setItem(TEXT_SIZE_KEY, "larger");
    expect(readReadingLang()).toBe("ur");
    expect(readTextSize()).toBe("larger");
  });

  it("writes the caption scale onto the page", () => {
    applyTextSize("large");
    expect(document.documentElement.dataset.textSize).toBe("large");
    expect(document.documentElement.style.getPropertyValue("--caption-scale")).toBe(String(CAPTION_SCALE.large));
  });

  it("sets the stored size before first paint with the boot script, at the app's own scale", () => {
    const root = document.documentElement;
    for (const size of TEXT_SIZES) {
      window.localStorage.setItem(TEXT_SIZE_KEY, size);
      new Function(TEXT_SIZE_BOOT_SCRIPT)();
      expect(root.dataset.textSize).toBe(size);
      expect(root.style.getPropertyValue("--caption-scale")).toBe(String(CAPTION_SCALE[size]));
    }
    expect(root.style.getPropertyValue("--caption-scale")).toBe("1.4");
  });

  it("falls back to the normal size in the boot script for anything else stored", () => {
    const root = document.documentElement;
    for (const stored of ["huge", "", "Normal", "constructor", "__proto__", null]) {
      window.localStorage.setItem(TEXT_SIZE_KEY, "larger");
      new Function(TEXT_SIZE_BOOT_SCRIPT)();
      if (stored === null) window.localStorage.removeItem(TEXT_SIZE_KEY);
      else window.localStorage.setItem(TEXT_SIZE_KEY, stored);
      new Function(TEXT_SIZE_BOOT_SCRIPT)();
      expect(root.dataset.textSize).toBe("normal");
      expect(root.style.getPropertyValue("--caption-scale")).toBe("1");
    }
  });

  it("tells every open screen about a change at once, in the same tab", () => {
    const first = renderHook(() => useTextSize());
    const second = renderHook(() => useTextSize());
    const reading = renderHook(() => useReadingLang());
    act(() => first.result.current[1]("large"));
    expect(first.result.current[0]).toBe("large");
    expect(second.result.current[0]).toBe("large");
    expect(document.documentElement.dataset.textSize).toBe("large");
    act(() => reading.result.current[1]("ur"));
    expect(reading.result.current[0]).toBe("ur");
  });

  it("follows a change made in another tab", () => {
    const reading = renderHook(() => useReadingLang());
    act(() => {
      window.localStorage.setItem(READING_LANG_KEY, "hi");
      window.dispatchEvent(new StorageEvent("storage", { key: READING_LANG_KEY }));
    });
    expect(reading.result.current[0]).toBe("hi");
  });
});

describe("Voice cards made on this phone", () => {
  it("reads the Voice card screens' list and skips anything else", () => {
    const raw = JSON.stringify([
      { id: "abc123", ownerToken: "t", speakerName: "Fatima", createdAt: "2026-12-13T10:00:00Z" },
      { id: 7, speakerName: "bad" },
    ]);
    expect(parseOwnedCards(raw)).toEqual([{ id: "abc123", speakerName: "Fatima", createdAt: "2026-12-13T10:00:00Z" }]);
    expect(parseOwnedCards("not json")).toEqual([]);
    expect(parseOwnedCards(null)).toEqual([]);
  });

  it("ignores the fields Home does not show, such as place and pattern", () => {
    const raw = JSON.stringify([
      { id: "c1", speakerName: "Saeed", createdAt: "2026-12-14T00:00:00Z", place: null, pattern: { version: 1, columns: [] } },
    ]);
    expect(parseOwnedCards(raw)).toEqual([{ id: "c1", speakerName: "Saeed", createdAt: "2026-12-14T00:00:00Z" }]);
  });

  it("shows a card made in this tab at once, when the card screens announce it", () => {
    const owned = renderHook(() => useOwnedCards());
    expect(owned.result.current).toEqual([]);
    act(() => {
      window.localStorage.setItem(OWNED_CARDS_KEY, JSON.stringify([{ id: "c2", speakerName: "Mariam", createdAt: "" }]));
      window.dispatchEvent(new Event(OWNED_CARDS_EVENT));
    });
    expect(owned.result.current.map((card) => card.id)).toEqual(["c2"]);
  });

  it("names a small card's shared element as the card page names its open card", () => {
    expect(voiceCardMorphName("abc123")).toBe("card-abc123");
  });
});
