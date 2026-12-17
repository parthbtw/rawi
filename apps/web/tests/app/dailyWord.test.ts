import { describe, expect, it } from "vitest";
import {
  DAILY_ORDER,
  dailyWord,
  FIRST_DAY,
  lineSaying,
  msToNextUaeMidnight,
  OPENING,
  storyMoment,
  uaeDay,
} from "@/lib/app/dailyWord";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { storyById } from "@/lib/stories";

// Phrase of the day, as Parth asked on 17 December: one heritage word a day,
// picked from the glossary by the date in the UAE in a fixed order, so every
// phone shows the same word on the same day and it changes at midnight UAE
// time. Times below are written with their offset: +04:00 is the UAE.

function wordAt(when: string): string {
  return dailyWord(uaeDay(Date.parse(when))).id;
}

describe("the word of the day", () => {
  it("is the same all day in the UAE", () => {
    expect(wordAt("2026-12-18T00:00:00+04:00")).toBe("mazayna");
    expect(wordAt("2026-12-18T09:30:00+04:00")).toBe("mazayna");
    expect(wordAt("2026-12-18T23:59:59.999+04:00")).toBe("mazayna");
  });

  it("changes at midnight in the UAE", () => {
    expect(wordAt("2026-12-18T19:59:59.999Z")).toBe("mazayna");
    expect(wordAt("2026-12-18T20:00:00.000Z")).toBe("saqqar");
  });

  it("does not change at the phone's own midnight elsewhere", () => {
    // The pick reads the moment, never the phone's clock face: midnight on a
    // phone set to London, Mumbai or New York is not a new day in the UAE.
    for (const [before, after] of [
      ["2026-12-18T23:59:59.999Z", "2026-12-19T00:00:00.000Z"], // London
      ["2026-12-18T23:59:59.999+05:30", "2026-12-19T00:00:00.000+05:30"], // Mumbai
      ["2026-12-18T23:59:59.999-05:00", "2026-12-19T00:00:00.000-05:00"], // New York
    ]) {
      expect(wordAt(after)).toBe(wordAt(before));
    }
    expect(wordAt("2026-12-19T00:00:00.000Z")).toBe("saqqar");
    expect(wordAt("2026-12-19T00:00:00.000-05:00")).toBe("saqqar");
  });

  it("falls on these words from 18 to 26 December, with the story words on the judging days", () => {
    const days = ["18", "19", "20", "21", "22", "23", "24", "25", "26"].map((day) =>
      wordAt(`2026-12-${day}T12:00:00+04:00`),
    );
    expect(days).toEqual([
      "mazayna",
      "saqqar",
      "shir-nabati",
      "bisht",
      "saloona",
      "kanaad",
      "hijin",
      "taghrooda",
      "dabbas",
    ]);
    // Judging runs 21 to 23 December: each of those days has a story line.
    for (const day of ["21", "22", "23"]) {
      expect(storyMoment(wordAt(`2026-12-${day}T12:00:00+04:00`))).not.toBeNull();
    }
  });

  it("holds every checked glossary word once a round, and none still being checked", () => {
    const ids = DAILY_ORDER.map((term) => term.id);
    expect(new Set(ids).size).toBe(ids.length);
    const checked = GLOSSARY_TERMS.filter((term) => term.status === "verified").map((term) => term.id);
    expect([...ids].sort()).toEqual([...checked].sort());
    expect(ids.slice(0, OPENING.length)).toEqual([...OPENING]);
    // After the opening days the other words follow in glossary order.
    const rest = checked.filter((id) => !(OPENING as readonly string[]).includes(id));
    expect(ids.slice(OPENING.length)).toEqual(rest);
  });

  it("starts the order again after the last word, and counts back before the first day", () => {
    expect(dailyWord(FIRST_DAY + DAILY_ORDER.length).id).toBe("mazayna");
    expect(dailyWord(FIRST_DAY - 1).id).toBe(DAILY_ORDER[DAILY_ORDER.length - 1].id);
    expect(dailyWord(FIRST_DAY - DAILY_ORDER.length).id).toBe("mazayna");
  });
});

describe("the next midnight in the UAE", () => {
  it("is a second away at 23:59:59 and a whole day away at midnight", () => {
    expect(msToNextUaeMidnight(Date.parse("2026-12-20T23:59:59+04:00"))).toBe(1000);
    expect(msToNextUaeMidnight(Date.parse("2026-12-21T00:00:00+04:00"))).toBe(24 * 60 * 60 * 1000);
  });
});

describe("a word's story line", () => {
  it("is the saved story line that says it, with its times", () => {
    expect(storyMoment("bisht")).toMatchObject({ story: { id: "heritage-2" }, segment: { start: 0.13, end: 2.4 } });
    expect(storyMoment("saloona")).toMatchObject({ story: { id: "heritage-2" }, segment: { start: 3.52, end: 5.95 } });
    expect(storyMoment("kanaad")).toMatchObject({ story: { id: "heritage-2" }, segment: { start: 7.06, end: 9.47 } });
  });

  it("is missing for a word no saved story says", () => {
    expect(storyMoment("mazayna")).toBeNull();
    expect(storyMoment("no-such-word")).toBeNull();
  });

  it("exists for only three glossary words today, all in the computer voice example story", () => {
    // The real Mixat stories say no glossary word. If a story with more
    // words is saved, this list grows and the PR text should say so.
    const spoken = GLOSSARY_TERMS.filter((term) => storyMoment(term.id) !== null).map((term) => term.id);
    expect(spoken.sort()).toEqual(["bisht", "kanaad", "saloona"]);
    expect(new Set(spoken.map((id) => storyMoment(id)?.story.source))).toEqual(new Set(["synthetic"]));
  });

  it("comes only from a computer voiced story, which is what the card's note says", () => {
    const example = storyById("heritage-2");
    if (!example) throw new Error("the example story is missing");
    // The same lines in a story of real speech do not count: the card would
    // call a real person's voice a computer voice.
    const real = { ...example, id: "real-speech", source: "mixat" as const };
    expect(lineSaying("bisht", [real])).toBeNull();
    expect(lineSaying("bisht", [real, example])).toMatchObject({ story: { id: "heritage-2" }, segment: { start: 0.13 } });
  });
});
