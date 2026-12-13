import { describe, expect, it } from "vitest";
import { CaptionReveal, captionWords, DEFAULT_REVEAL } from "@/lib/live/reveal";

const line = (id: number, text: string, arrivedAt: number) => ({ id, text, arrivedAt });

describe("CaptionReveal", () => {
  it("starts the words of a line one gap apart from its arrival", () => {
    const reveal = new CaptionReveal({ gapMs: 60, wordMs: 180 });
    const first = line(0, "السلام عليكم ورحمة الله", 1000);
    expect(reveal.wordStarts(first)).toEqual([1000, 1060, 1120, 1180]);
    expect(reveal.settledAt(first)).toBe(1360);
  });

  it("lets lines that arrive together follow one another in order", () => {
    const reveal = new CaptionReveal({ gapMs: 60 });
    expect(reveal.wordStarts(line(0, "كان أبوي يقول", 1000))).toEqual([1000, 1060, 1120]);
    expect(reveal.wordStarts(line(1, "شحالكم", 1000))).toEqual([1180]);
    // A line that comes after the others have finished starts on arrival.
    expect(reveal.wordStarts(line(2, "مرحبا", 5000))).toEqual([5000]);
  });

  it("lets no line wait longer than the longest wait after a burst", () => {
    const reveal = new CaptionReveal({ gapMs: 60, maxWaitMs: 600 });
    const long = Array.from({ length: 20 }, (_, i) => `كلمة${i}`).join(" ");
    reveal.wordStarts(line(0, long, 1000));
    // The burst would make the next line wait 1200 ms; it begins after 600.
    expect(reveal.wordStarts(line(1, "وبعدين", 1000))).toEqual([1600]);
  });

  it("answers the same for a line asked twice, and shows old lines at once", () => {
    const reveal = new CaptionReveal();
    const old = line(0, "قديم جدا", 0);
    const first = reveal.wordStarts(old);
    expect(reveal.wordStarts(old)).toBe(first);
    // Long settled by the time a screen opened later draws it.
    expect(reveal.settledAt(old)).toBeLessThan(1000);
    reveal.clear();
    expect(reveal.wordStarts(line(0, "جديد", 2000))).toEqual([2000]);
  });

  it("uses the design's word timing by default", () => {
    expect(DEFAULT_REVEAL).toEqual({ wordMs: 180, gapMs: 60, maxWaitMs: 600 });
  });

  it("counts words at spaces", () => {
    expect(captionWords("  تعال هنا ،  يا ولدي ")).toEqual(["تعال", "هنا", "،", "يا", "ولدي"]);
  });
});
