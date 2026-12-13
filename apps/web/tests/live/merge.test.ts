import { describe, expect, it } from "vitest";
import { mergeShared, sameWord, splitAtTime } from "@/lib/live/merge";

const shared = { beforeSeconds: 12, afterSeconds: 6, sharedSeconds: 0.6 };

describe("mergeShared", () => {
  it("keeps a word heard in both captions once, from the caption that heard all of it", () => {
    // The cut fell inside "السمك": the first caption heard only "السم".
    expect(
      mergeShared({
        before: "ذهبنا إلى السوق واشترينا السم",
        after: "واشترينا السمك والرطب من المحل",
        ...shared,
      }),
    ).toEqual({
      before: "ذهبنا إلى السوق واشترينا",
      after: "السمك والرطب من المحل",
      method: "words",
    });
  });

  it("joins on a run of several agreeing words", () => {
    expect(
      mergeShared({
        before: "قال لي أبوي إن الرطب هذا",
        after: "الرطب هذا من نخلنا",
        ...shared,
      }),
    ).toEqual({ before: "قال لي أبوي إن الرطب", after: "هذا من نخلنا", method: "words" });
  });

  it("drops the broken words at both edges", () => {
    // "المجلس" was cut at the start of the second piece and "القهوة" at the
    // end of the first.
    expect(
      mergeShared({
        before: "في المجلس نشرب القهو",
        after: "لس نشرب القهوة مع التمر",
        ...shared,
      }),
    ).toEqual({ before: "في المجلس نشرب", after: "القهوة مع التمر", method: "words" });
  });

  it("keeps both captions whole when the cut fell between two words", () => {
    expect(
      mergeShared({ before: "هذا بيت جدي", after: "جدي في ليوا", ...shared }),
    ).toEqual({ before: "هذا بيت جدي", after: "في ليوا", method: "words" });
  });

  it("matches words whatever their alef, ta marbuta or diacritics", () => {
    expect(
      mergeShared({ before: "ركبنا الناقة", after: "الناقه وسرنا", ...shared }),
    ).toEqual({ before: "ركبنا الناقة", after: "وسرنا", method: "words" });
    expect(sameWord("الى", "الى")).toBe(true);
  });

  it("splits by time when no word agrees", () => {
    // 20 words in 10 s: about one word in the 0.6 s past the cut.
    const before = Array.from({ length: 20 }, (_, i) => `كلمة${i}`).join(" ");
    const after = Array.from({ length: 10 }, (_, i) => `لفظ${i}`).join(" ");
    const result = mergeShared({
      before,
      beforeSeconds: 10,
      after,
      afterSeconds: 5,
      sharedSeconds: 0.6,
    });
    expect(result.method).toBe("time");
    expect(result.before.split(" ")).toHaveLength(19);
    expect(result.after.split(" ")).toHaveLength(9);
    expect(result.after.startsWith("لفظ1")).toBe(true);
  });

  it("ignores a chance match far from the cut", () => {
    const result = mergeShared({
      before: "في الصيف نروح البحر كل يوم ونصيد السمك",
      after: "ونرجع البيت بعد المغرب ونتعشى البحر",
      beforeSeconds: 10,
      afterSeconds: 8,
      sharedSeconds: 0.6,
    });
    expect(result.method).toBe("time");
  });

  it("does not trust one agreeing word of two letters", () => {
    const result = mergeShared({
      before: "جلسنا مع الشيبان في",
      after: "في العصر تحت السدرة",
      beforeSeconds: 4,
      afterSeconds: 4,
      sharedSeconds: 0.6,
    });
    expect(result.method).toBe("time");
  });

  it("passes an empty caption through", () => {
    expect(mergeShared({ before: "", after: " مرحبا ", ...shared })).toEqual({
      before: "",
      after: "مرحبا",
      method: "none",
    });
  });

  it("keeps punctuation with its word", () => {
    expect(
      mergeShared({ before: "تعال هنا ، يا ولدي", after: "ولدي اسمعني", ...shared }),
    ).toEqual({ before: "تعال هنا ، يا ولدي", after: "اسمعني", method: "words" });
  });
});

describe("sameWord", () => {
  it("accepts small differences in long words only", () => {
    expect(sameWord("السمك", "السم")).toBe(true);
    expect(sameWord("القهوه", "القهو")).toBe(true);
    expect(sameWord("في", "فى")).toBe(false);
    expect(sameWord("الرطب", "البحر")).toBe(false);
    expect(sameWord("", "")).toBe(false);
  });
});

describe("splitAtTime", () => {
  // Five words of five letters: each takes a fifth of a 6 s line, 1.2 s.
  const line = "كتبوا سمعنا ركضوا جلسوا دخلوا";

  it("places words by their letters and splits after the last one that ends in time", () => {
    const split = splitAtTime(line, 10, 16, 13.7);
    expect(split).toMatchObject({ first: "كتبوا سمعنا ركضوا", second: "جلسوا دخلوا" });
    expect(split.time).toBeCloseTo(13.6, 9);
    const earlier = splitAtTime(line, 10, 16, 13.5);
    expect(earlier).toMatchObject({ first: "كتبوا سمعنا", second: "ركضوا جلسوا دخلوا" });
    expect(earlier.time).toBeCloseTo(12.4, 9);
  });

  it("gives longer words more of the time", () => {
    // Weights 3, 6 and 9 of 18 (letters, plus one for the gap after each).
    const split = splitAtTime("يا والله واشترينا", 0, 6, 1.5);
    expect(split).toMatchObject({ first: "يا", second: "والله واشترينا" });
    expect(split.time).toBeCloseTo(1, 9);
    expect(splitAtTime("يا والله واشترينا", 0, 6, 3.5).time).toBeCloseTo(3, 9);
  });

  it("keeps the last words in the second part however late the moment", () => {
    expect(splitAtTime(line, 0, 6, 100, 2)).toMatchObject({
      first: "كتبوا سمعنا ركضوا",
      second: "جلسوا دخلوا",
    });
    expect(splitAtTime("كلمة", 0, 1, 100, 1)).toEqual({ first: "", second: "كلمة", time: 0 });
  });

  it("shows nothing when the moment comes before the first word ends", () => {
    expect(splitAtTime(line, 10, 16, 10.5)).toEqual({ first: "", second: line, time: 10 });
  });

  it("keeps punctuation with its word", () => {
    expect(splitAtTime("تعال هنا ، يا ولدي", 0, 5, 2.7, 1)).toMatchObject({
      first: "تعال هنا ،",
      second: "يا ولدي",
    });
  });
});
