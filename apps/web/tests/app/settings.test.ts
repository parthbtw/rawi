import { afterEach, describe, expect, it } from "vitest";
import { applyTextSize, CAPTION_SCALE, TEXT_SIZE_BOOT_SCRIPT, TEXT_SIZE_KEY } from "@/lib/app/textSize";
import { READING_LANG_KEY, readReadingLang, readTextSize } from "@/lib/app/settings";
import { parseOwnedCards } from "@/lib/app/voiceCards";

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

  it("sets the stored size before first paint with the boot script", () => {
    window.localStorage.setItem(TEXT_SIZE_KEY, "larger");
    new Function(TEXT_SIZE_BOOT_SCRIPT)();
    expect(document.documentElement.dataset.textSize).toBe("larger");
    expect(document.documentElement.style.getPropertyValue("--caption-scale")).toBe("1.4");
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
});
