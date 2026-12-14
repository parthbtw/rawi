import { describe, expect, it } from "vitest";
import { expectedEnglishLines } from "@/lib/app/translationSpace";

describe("room kept for an English line", () => {
  it("keeps one line for a short caption", () => {
    expect(expectedEnglishLines("")).toBe(1);
    expect(expectedEnglishLines("العريس لبس البشت يوم عرسه.")).toBe(1);
  });

  it("keeps more lines for a long caption, up to four", () => {
    expect(expectedEnglishLines("ا".repeat(60))).toBe(2);
    expect(expectedEnglishLines("ا".repeat(500))).toBe(4);
  });
});
