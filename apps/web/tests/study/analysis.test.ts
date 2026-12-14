import { describe, expect, it } from "vitest";
import { analyse, formatMean } from "@/lib/study/analysis";
import { NO_ABOUT, startSession } from "@/lib/study/session";
import { answerCurrent, finishedSession, minutes } from "./helpers";

// Answers that depend only on the kind of captions, so the expected counts
// are easy to check by hand: question 1 is right with Rawi's captions and
// wrong with the general model's.
const RIGHT_WITH_RAWI = { gist: 0, understood: 5, trust: 4 } as const;
const WRONG_WITH_GENERAL = { gist: 2, understood: 3, trust: 2 } as const;

describe("counting the study", () => {
  it("counts right answers to question 1 under each kind, out of the answers given", () => {
    const sessions = [1, 2, 3, 4, 5, 6].map((person) =>
      finishedSession(person, (_, kind) => (kind === "rawi" ? RIGHT_WITH_RAWI : WRONG_WITH_GENERAL)),
    );
    const result = analyse(sessions);
    expect(result.counted.map((s) => s.person)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.notCounted).toEqual([]);
    expect(result.byKind.rawi.right).toBe(30);
    expect(result.byKind.rawi.answered).toBe(30);
    expect(result.byKind.general.right).toBe(0);
    expect(result.byKind.general.answered).toBe(30);
    expect(result.better).toEqual({ rawi: 6, general: 0, same: 0 });
    expect(result.answers).toHaveLength(60);
  });

  it("averages questions 2 and 3 under each kind and counts each answer", () => {
    const sessions = [1, 2].map((person) =>
      finishedSession(person, (_, kind) => (kind === "rawi" ? RIGHT_WITH_RAWI : WRONG_WITH_GENERAL)),
    );
    const { byKind } = analyse(sessions);
    expect(byKind.rawi.understood).toEqual({ mean: 5, counts: [0, 0, 0, 0, 10] });
    expect(byKind.rawi.trust).toEqual({ mean: 4, counts: [0, 0, 0, 10, 0] });
    expect(byKind.general.understood).toEqual({ mean: 3, counts: [0, 0, 10, 0, 0] });
    expect(byKind.general.trust).toEqual({ mean: 2, counts: [0, 10, 0, 0, 0] });
  });

  it("says per person who had more right, or the same", () => {
    const allRight = finishedSession(1, () => RIGHT_WITH_RAWI);
    const rawiBetter = finishedSession(2, (_, kind) => (kind === "rawi" ? RIGHT_WITH_RAWI : WRONG_WITH_GENERAL));
    const generalBetter = finishedSession(3, (_, kind) => (kind === "general" ? RIGHT_WITH_RAWI : WRONG_WITH_GENERAL));
    const result = analyse([allRight, rawiBetter, generalBetter]);
    expect(result.people.map((p) => [p.person, p.right.rawi, p.right.general, p.better])).toEqual([
      [1, 5, 5, "same"],
      [2, 5, 0, "rawi"],
      [3, 0, 5, "general"],
    ]);
    expect(result.better).toEqual({ rawi: 1, general: 1, same: 1 });
    // Every answer given counts as answered, right or wrong.
    expect(result.people.map((p) => [p.answered.rawi, p.answered.general])).toEqual([
      [5, 5],
      [5, 5],
      [5, 5],
    ]);
  });

  it("counts only the first finished session of a number and lists the other", () => {
    const first = finishedSession(3, () => RIGHT_WITH_RAWI, { id: "session-first", start: 20 });
    const second = finishedSession(3, () => WRONG_WITH_GENERAL, { id: "session-second", start: 40 });
    const result = analyse([second, first]);
    expect(result.counted.map((s) => s.id)).toEqual(["session-first"]);
    expect(result.notCounted.map((n) => [n.session.id, n.reason])).toEqual([["session-second", "repeat"]]);
  });

  it("counts the session that finished first, even when the other one started first", () => {
    // Person 3 starts, stops after the practice clip and finishes an hour later.
    // Meanwhile a second session with the same number starts and finishes.
    const slow = finishedSession(3, () => RIGHT_WITH_RAWI, { id: "session-slow", start: 0, clipsAt: 60 });
    const quick = finishedSession(3, () => WRONG_WITH_GENERAL, { id: "session-quick", start: 10 });
    expect(Date.parse(slow.startedAt)).toBeLessThan(Date.parse(quick.startedAt));
    expect(Date.parse(quick.finishedAt ?? "")).toBeLessThan(Date.parse(slow.finishedAt ?? ""));
    for (const order of [[slow, quick], [quick, slow]]) {
      const result = analyse(order);
      expect(result.counted.map((s) => s.id)).toEqual(["session-quick"]);
      expect(result.notCounted.map((n) => [n.session.id, n.reason])).toEqual([["session-slow", "repeat"]]);
    }
  });

  it("lists the counted sessions by person number, whatever order they finished in", () => {
    const sessions = [5, 2, 6, 1].map((person, index) =>
      finishedSession(person, () => RIGHT_WITH_RAWI, { start: index * 20 }),
    );
    const result = analyse(sessions);
    expect(result.counted.map((s) => s.person)).toEqual([1, 2, 5, 6]);
    expect(result.people.map((p) => p.person)).toEqual([1, 2, 5, 6]);
  });

  it("leaves out an unfinished session and says why", () => {
    const unfinished = answerCurrent(
      startSession({ id: "session-open", person: 4, appLanguage: "en", about: NO_ABOUT, now: minutes(0) }),
      RIGHT_WITH_RAWI,
      minutes(1),
    );
    const result = analyse([unfinished, finishedSession(1, () => RIGHT_WITH_RAWI)]);
    expect(result.counted.map((s) => s.person)).toEqual([1]);
    expect(result.notCounted.map((n) => [n.session.id, n.reason])).toEqual([["session-open", "unfinished"]]);
  });

  it("never counts the practice clip", () => {
    // The helper answers the practice clip wrongly with the lowest scores.
    const result = analyse([finishedSession(1, () => RIGHT_WITH_RAWI)]);
    expect(result.byKind.rawi.right + result.byKind.general.right).toBe(10);
    expect(result.answers.some((a) => a.clip === "heritage-2")).toBe(false);
  });

  it("gives empty summaries before the study has run", () => {
    const result = analyse([]);
    expect(result.byKind.rawi).toEqual({
      right: 0,
      answered: 0,
      understood: { mean: null, counts: [0, 0, 0, 0, 0] },
      trust: { mean: null, counts: [0, 0, 0, 0, 0] },
    });
    expect(formatMean(null)).toBe("");
    expect(formatMean(3.25)).toBe("3.3");
    expect(formatMean(4)).toBe("4.0");
  });
});
