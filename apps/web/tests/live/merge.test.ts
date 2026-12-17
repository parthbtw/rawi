import { describe, expect, it } from "vitest";
import {
  countWords,
  dropLeadingWords,
  holdTail,
  mergeShared,
  sameWord,
  splitAfterSentence,
  splitAtTime,
} from "@/lib/live/merge";

// Two captions around a cut at 11 s: the first ends at 12 s, the second
// starts at 10 s. The word tests do not depend on the times.
function merge(before: string, after: string) {
  return mergeShared({
    before: { start: 0, end: 12, text: before },
    after: [{ start: 10, end: 16, text: after }],
    cut: 11,
  });
}

describe("mergeShared", () => {
  it("keeps a word heard in both captions once, from the caption that heard all of it", () => {
    // The cut fell inside "السمك": the first caption heard only "السم".
    expect(merge("ذهبنا إلى السوق واشترينا السم", "واشترينا السمك والرطب من المحل")).toEqual({
      before: "ذهبنا إلى السوق واشترينا",
      after: "السمك والرطب من المحل",
      method: "words",
    });
  });

  it("joins on a run of several agreeing words", () => {
    expect(merge("قال لي أبوي إن الرطب هذا", "الرطب هذا من نخلنا")).toEqual({
      before: "قال لي أبوي إن الرطب",
      after: "هذا من نخلنا",
      method: "words",
    });
  });

  it("drops the broken words at both edges", () => {
    // "المجلس" was cut at the start of the second piece and "القهوة" at the
    // end of the first.
    expect(merge("في المجلس نشرب القهو", "لس نشرب القهوة مع التمر")).toEqual({
      before: "في المجلس نشرب",
      after: "القهوة مع التمر",
      method: "words",
    });
  });

  it("keeps both captions whole when the cut fell between two words", () => {
    expect(merge("هذا بيت جدي", "جدي في ليوا")).toEqual({
      before: "هذا بيت جدي",
      after: "في ليوا",
      method: "words",
    });
  });

  it("matches words whatever their alef, ta marbuta or diacritics", () => {
    expect(merge("ركبنا الناقة", "الناقه وسرنا")).toEqual({
      before: "ركبنا الناقة",
      after: "وسرنا",
      method: "words",
    });
    expect(sameWord("الى", "الى")).toBe(true);
  });

  it("splits the shared audio at the cut by time when no word agrees", () => {
    // Five-letter words take 0.5 s each: the first caption's twentieth word
    // runs from 9.5 to 10 s and the second's first from 9 to 9.5 s. Each
    // caption keeps the words whose middle lies on its own side of the cut.
    const before = { start: 0, end: 10, text: Array(20).fill("كتبوا").join(" ") };
    const after = [{ start: 9, end: 14, text: Array(10).fill("سمعنا").join(" ") }];
    expect(mergeShared({ before, after, cut: 9.6 })).toEqual({
      before: Array(19).fill("كتبوا").join(" "),
      after: Array(9).fill("سمعنا").join(" "),
      method: "time",
    });
    // A cut later in the shared audio keeps all of the first caption.
    const later = mergeShared({ before, after, cut: 9.9 });
    expect(later.before.split(" ")).toHaveLength(20);
    expect(later.after.split(" ")).toHaveLength(8);
  });

  it("keeps every word when each caption stops at its own side of the cut", () => {
    // From a recording with no pauses: the first piece ends its last line
    // before the cut at 13.95 s, the next starts its first line after it,
    // and the two share no word. Nothing was heard twice.
    expect(
      mergeShared({
        before: { start: 12.69, end: 13.85, text: "وكلينا رطن." },
        after: [{ start: 13.98, end: 16.23, text: "العريس لبس البشت يوم عرسه." }],
        cut: 13.95,
      }),
    ).toEqual({
      before: "وكلينا رطن.",
      after: "العريس لبس البشت يوم عرسه.",
      method: "time",
    });
  });

  it("times the words of each line of the second caption by that line", () => {
    // The broken word of the short first line lies before the cut and the
    // second line starts after it. Spread over both lines and the gap
    // between them, وطبخنا would seem to lie before the cut too.
    expect(
      mergeShared({
        before: { start: 5, end: 9, text: "جلسنا في البيت" },
        after: [
          { start: 8, end: 8.2, text: "يت" },
          { start: 9.2, end: 10, text: "وطبخنا الغدا" },
        ],
        cut: 9,
      }),
    ).toEqual({ before: "جلسنا في البيت", after: "وطبخنا الغدا", method: "time" });
  });

  it("ignores a chance match far from the cut", () => {
    const result = merge(
      "في الصيف نروح البحر كل يوم ونصيد السمك",
      "ونرجع البيت بعد المغرب ونتعشى البحر",
    );
    expect(result.method).toBe("time");
  });

  it("trusts an agreeing word with up to eight words around it, as 2 s of audio can hold", () => {
    // Four words of each caption, heard in other forms, lie around the one
    // word both agree on.
    expect(
      merge("رحنا المزاينة وشفنا الهجن الحلوة هناك", "يوم الجمعة الصبح بدري المزاينة كانت زحمة"),
    ).toEqual({ before: "رحنا المزاينة", after: "كانت زحمة", method: "words" });
    // Nine are too many: that word is said twice, not heard twice.
    expect(
      merge("رحنا المزاينة وشفنا الهجن الحلوة هناك", "يوم الجمعة الصبح بدري جدا المزاينة كانت زحمة")
        .method,
    ).toBe("time");
  });

  it("does not trust one agreeing word of two letters", () => {
    expect(merge("جلسنا مع الشيبان في", "في العصر تحت السدرة").method).toBe("time");
  });

  it("passes an empty caption through", () => {
    expect(merge("", " مرحبا ")).toEqual({ before: "", after: "مرحبا", method: "none" });
  });

  it("keeps punctuation with its word", () => {
    expect(merge("تعال هنا ، يا ولدي", "ولدي اسمعني")).toEqual({
      before: "تعال هنا ، يا ولدي",
      after: "اسمعني",
      method: "words",
    });
  });

  it("keeps punctuation that opens a line of the second caption with the word before it", () => {
    const result = mergeShared({
      before: { start: 0, end: 4, text: "قال لي أبوي" },
      after: [
        { start: 3, end: 3.6, text: "أبوي" },
        { start: 3.7, end: 5, text: "، تعال هنا" },
      ],
      cut: 3.5,
    });
    // The comma went with أبوي, which the first caption shows.
    expect(result).toEqual({ before: "قال لي أبوي", after: "تعال هنا", method: "words" });
    expect(countWords("أبوي ، تعال هنا") - countWords(result.after)).toBe(1);
  });
});

describe("splitAfterSentence", () => {
  it("splits after the last word that ends a sentence", () => {
    // Weights 6, 4, 6 and 7 of 23 over 2.3 s.
    const split = splitAfterSentence("ذهبنا إلى السوق. وبعدين", 0, 2.3);
    expect(split).toMatchObject({ first: "ذهبنا إلى السوق.", second: "وبعدين" });
    expect(split.time).toBeCloseTo(1.6, 9);
  });

  it("knows question and exclamation marks, and a mark after a quote", () => {
    expect(splitAfterSentence("وين رحت؟ قول", 0, 1).first).toBe("وين رحت؟");
    expect(splitAfterSentence("يا سلام! والله", 0, 1).first).toBe("يا سلام!");
    expect(splitAfterSentence("قال «تعال.» وراح", 0, 1).first).toBe("قال «تعال.»");
    expect(splitAfterSentence("قلت له . وراح", 0, 1).first).toBe("قلت له .");
  });

  it("leaves the first part empty when no word ends a sentence", () => {
    expect(splitAfterSentence("تعال هنا ، يا ولدي", 2, 4)).toEqual({
      first: "",
      second: "تعال هنا ، يا ولدي",
      time: 2,
    });
  });

  it("splits only the first words when asked, timed as part of the whole line", () => {
    // Weights 6, 4, 7 and 5 of 22 over 2.2 s.
    const split = splitAfterSentence("ذهبنا لهم. وجلسنا معهم.", 0, 2.2, 3);
    expect(split).toMatchObject({ first: "ذهبنا لهم.", second: "وجلسنا" });
    expect(split.time).toBeCloseTo(1, 9);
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

describe("countWords", () => {
  it("counts punctuation with its word", () => {
    expect(countWords("تعال هنا ، يا ولدي")).toBe(4);
    expect(countWords("  ")).toBe(0);
  });
});

describe("dropLeadingWords", () => {
  it("takes words off the first lines and drops the lines left empty", () => {
    const lines = [
      { text: "السوق", n: 0 },
      { text: "واشترينا السمك والرطب", n: 1 },
      { text: "وجينا", n: 2 },
    ];
    expect(dropLeadingWords(lines, 2)).toEqual([
      { text: "السمك والرطب", n: 1 },
      { text: "وجينا", n: 2 },
    ]);
    expect(dropLeadingWords(lines, 0)).toEqual(lines);
  });

  it("counts the words of the lines as one text, punctuation with the word before it", () => {
    const lines = [{ text: "تعال هنا" }, { text: "، يا ولدي" }];
    expect(countWords(lines.map((line) => line.text).join(" "))).toBe(4);
    expect(dropLeadingWords(lines, 1)).toEqual([{ text: "هنا" }, { text: "، يا ولدي" }]);
    expect(dropLeadingWords(lines, 2)).toEqual([{ text: "يا ولدي" }]);
    // Punctuation that opens the first line has no word before it.
    expect(countWords("، هنا")).toBe(2);
    expect(dropLeadingWords([{ text: "، هنا" }], 1)).toEqual([{ text: "هنا" }]);
  });
});

describe("holdTail", () => {
  // Five words of five letters: each takes a fifth of a 6 s line, 1.2 s.
  const line = "كتبوا سمعنا ركضوا جلسوا دخلوا";

  it("holds the lines that start in the shared audio whole", () => {
    const lines = [
      { start: 0, end: 6, text: line, n: 0 },
      { start: 6.6, end: 7.2, text: "ذهبنا", n: 1 },
      { start: 7.3, end: 8, text: "واشترينا السمك", n: 2 },
    ];
    expect(holdTail(lines, 6.5, 2)).toEqual({
      shown: [lines[0]],
      held: { start: 6.6, end: 8, text: "ذهبنا واشترينا السمك", n: 1 },
      rest: false,
    });
  });

  it("holds the rest of a line that runs into the shared audio", () => {
    const tail = holdTail([{ start: 0, end: 6, text: line }], 3.7, 2);
    expect(tail.shown).toHaveLength(1);
    expect(tail.shown[0]).toMatchObject({ start: 0, text: "كتبوا سمعنا ركضوا" });
    expect(tail.shown[0].end).toBeCloseTo(3.6, 9);
    expect(tail.held).toMatchObject({ end: 6, text: "جلسوا دخلوا" });
    expect(tail.held?.start).toBeCloseTo(3.6, 9);
    expect(tail.rest).toBe(true);
  });

  it("holds the rest of a line together with the lines after it", () => {
    const tail = holdTail(
      [
        { start: 0, end: 6, text: line },
        { start: 6.2, end: 7, text: "واشترينا" },
      ],
      5,
      1,
    );
    expect(tail.shown.map((part) => part.text)).toEqual(["كتبوا سمعنا ركضوا جلسوا"]);
    expect(tail.held).toMatchObject({ end: 7, text: "دخلوا واشترينا" });
    expect(tail.held?.start).toBeCloseTo(4.8, 9);
    expect(tail.rest).toBe(true);
  });

  it("holds at least the words asked for, from the line before if need be", () => {
    const tail = holdTail(
      [
        { start: 0, end: 6, text: line },
        { start: 8, end: 9, text: "واشترينا" },
      ],
      7.5,
      2,
    );
    expect(tail.shown.map((part) => part.text)).toEqual(["كتبوا سمعنا ركضوا جلسوا"]);
    expect(tail.held).toMatchObject({ end: 9, text: "دخلوا واشترينا" });
    expect(tail.rest).toBe(true);
  });

  it("holds a whole line when its first word ends in the shared audio", () => {
    expect(holdTail([{ start: 0, end: 6, text: line }], 1, 2)).toEqual({
      shown: [],
      held: { start: 0, end: 6, text: line },
      rest: false,
    });
  });

  it("splits a line that runs into the shared audio after the last sentence it ends in time", () => {
    // The moment falls in the fourth word; the second ends a sentence, and
    // 1.2 s of the unfinished sentence after it would show.
    const tail = holdTail([{ start: 0, end: 6, text: "كتبوا سمعنا. ركضوا جلسوا دخلوا" }], 4, 2, 3);
    expect(tail.shown).toMatchObject([{ start: 0, text: "كتبوا سمعنا." }]);
    expect(tail.shown[0].end).toBeCloseTo(2.4, 9);
    expect(tail.held).toMatchObject({ end: 6, text: "ركضوا جلسوا دخلوا" });
    expect(tail.held?.start).toBeCloseTo(2.4, 9);
    expect(tail.rest).toBe(true);
  });

  it("shows the first words of a long unfinished sentence after a sentence end at once", () => {
    // Ten words of 1.2 s each; the second ends a sentence and the moment
    // falls in the ninth, so 7.2 s of an unfinished sentence would show.
    const lines = [
      { start: 0, end: 12, text: "كتبوا سمعنا. ركضوا جلسوا دخلوا خرجوا لعبوا ضحكوا ناموا شربوا" },
    ];
    const tail = holdTail(lines, 10.7, 2, 3);
    expect(tail.shown.map((part) => part.text)).toEqual([
      "كتبوا سمعنا. ركضوا جلسوا دخلوا خرجوا لعبوا ضحكوا",
    ]);
    expect(tail.shown[0].end).toBeCloseTo(9.6, 9);
    expect(tail.held).toMatchObject({ end: 12, text: "ناموا شربوا" });
    expect(tail.held?.start).toBeCloseTo(9.6, 9);
    expect(tail.rest).toBe(true);
    // Allowed to wait 8 s, the unfinished sentence waits whole.
    const waits = holdTail(lines, 10.7, 2, 8);
    expect(waits.shown.map((part) => part.text)).toEqual(["كتبوا سمعنا."]);
    expect(waits.held?.text).toBe("ركضوا جلسوا دخلوا خرجوا لعبوا ضحكوا ناموا شربوا");
    expect(waits.held?.start).toBeCloseTo(2.4, 9);
  });

  it("holds a line whole when only a short phrase of an unfinished sentence would show", () => {
    // 3.6 s of the line would show now.
    const lines = [{ start: 0, end: 6, text: line }];
    expect(holdTail(lines, 4, 2, 4)).toEqual({ shown: [], held: lines[0], rest: false });
    // With 3 s, the sentence has run too long to wait whole.
    const tail = holdTail(lines, 4, 2, 3);
    expect(tail.shown.map((part) => part.text)).toEqual(["كتبوا سمعنا ركضوا"]);
    expect(tail.held?.text).toBe("جلسوا دخلوا");
    expect(tail.rest).toBe(true);
  });

  it("holds nothing when no word lies in the shared audio and none is asked for", () => {
    const lines = [{ start: 0, end: 6, text: line }];
    expect(holdTail(lines, 7, 0)).toEqual({ shown: lines, held: null, rest: false });
    // A line that ends a hair after the moment counts as ending in time.
    expect(holdTail(lines, 6 - 1e-10, 0)).toEqual({ shown: lines, held: null, rest: false });
    expect(holdTail([], 7, 2)).toEqual({ shown: [], held: null, rest: false });
  });
});
