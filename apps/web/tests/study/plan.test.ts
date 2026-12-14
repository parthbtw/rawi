import { describe, expect, it } from "vitest";
import draw from "@/lib/study/draw.json";
import { GIST_QUESTIONS, PRACTICE } from "@/lib/study/instrument";
import {
  groupOf,
  hashText,
  isPersonNumber,
  KEEP_APART,
  keepsLimits,
  kindOf,
  LAST_PERSON,
  MAX_RUN,
  optionOrderFor,
  planFor,
  seededRandom,
  shuffle,
  STUDY_CLIPS,
} from "@/lib/study/plan";
import { GENERAL_MODEL, RAWI_MODEL } from "@/lib/study/settings";

const PEOPLE = Array.from({ length: LAST_PERSON }, (_, i) => i + 1);

describe("the clips of the study", () => {
  it("are the ten clips of the draw, in its order, each with its questions", () => {
    expect(STUDY_CLIPS).toEqual(draw.chosen);
    expect(new Set(STUDY_CLIPS).size).toBe(10);
    for (const clip of [...draw.chosen, ...draw.reserves]) {
      expect(GIST_QUESTIONS[clip]?.options, clip).toHaveLength(4);
    }
    expect(PRACTICE.options).toHaveLength(4);
  });

  it("keep the two clips of one recording apart", () => {
    expect(KEEP_APART).toEqual([["mixat-test-00163", "mixat-test-00164"]]);
    for (const [a, b] of KEEP_APART) {
      expect(STUDY_CLIPS).toContain(a);
      expect(STUDY_CLIPS).toContain(b);
    }
  });
});

describe("who sees what", () => {
  it("puts odd numbers in group A and even numbers in group B", () => {
    expect([1, 2, 3, 4, 5, 6].map(groupOf)).toEqual(["A", "B", "A", "B", "A", "B"]);
  });

  it("shows group A clips 1 to 5 with the general model and 6 to 10 with Rawi, group B the reverse", () => {
    expect(STUDY_CLIPS.map((_, index) => kindOf(1, index))).toEqual([
      ...Array(5).fill("general"),
      ...Array(5).fill("rawi"),
    ]);
    expect(STUDY_CLIPS.map((_, index) => kindOf(2, index))).toEqual([
      ...Array(5).fill("rawi"),
      ...Array(5).fill("general"),
    ]);
  });

  it("shows every clip with both kinds of captions, three times each, to six people", () => {
    const seen = new Map<string, string[]>();
    for (const person of [1, 2, 3, 4, 5, 6]) {
      for (const planned of planFor(person)) {
        seen.set(planned.clip, [...(seen.get(planned.clip) ?? []), planned.kind]);
      }
    }
    for (const clip of STUDY_CLIPS) {
      const kinds = seen.get(clip) ?? [];
      expect(kinds.filter((k) => k === "general"), clip).toHaveLength(3);
      expect(kinds.filter((k) => k === "rawi"), clip).toHaveLength(3);
    }
  });

  it.each(PEOPLE)("gives person %i all ten clips, five of each kind, within both limits", (person) => {
    const plan = planFor(person);
    expect(plan.map((p) => p.clip).sort()).toEqual([...STUDY_CLIPS].sort());
    expect(plan.filter((p) => p.kind === "rawi")).toHaveLength(5);
    expect(keepsLimits(plan)).toBe(true);
    for (const planned of plan) {
      expect(planned.kind).toBe(kindOf(person, STUDY_CLIPS.indexOf(planned.clip)));
      expect(planned.model).toBe(planned.kind === "rawi" ? RAWI_MODEL.key : GENERAL_MODEL.key);
      expect([...planned.optionOrder].sort()).toEqual([0, 1, 2, 3]);
    }
  });

  it("gives the same plan to the same number every time", () => {
    expect(planFor(3)).toEqual(planFor(3));
    expect(optionOrderFor(3, STUDY_CLIPS[0])).toEqual(optionOrderFor(3, STUDY_CLIPS[0]));
  });

  it("pins the order of person 1 and person 2, so the generator never changes under the study", () => {
    expect(planFor(1).map((p) => `${p.clip.slice(-5)} ${p.kind}`)).toEqual(PERSON_1);
    expect(planFor(2).map((p) => `${p.clip.slice(-5)} ${p.kind}`)).toEqual(PERSON_2);
  });

  it("mixes the order between people", () => {
    const orders = new Set(PEOPLE.slice(0, 12).map((person) => planFor(person).map((p) => p.clip).join()));
    expect(orders.size).toBe(12);
  });

  it("mixes the order of question 1's answers between people", () => {
    for (const clip of STUDY_CLIPS) {
      const orders = new Set(PEOPLE.slice(0, 12).map((person) => optionOrderFor(person, clip).join()));
      expect(orders.size, clip).toBeGreaterThan(1);
    }
  });

  it("pins the answer order of person 1, so it never changes under the study", () => {
    expect(planFor(1).map((p) => p.optionOrder)).toEqual(PERSON_1_ANSWERS);
  });

  it("refuses numbers outside 1 to 99", () => {
    for (const bad of [0, -1, 100, 2.5, Number.NaN]) {
      expect(isPersonNumber(bad)).toBe(false);
      expect(() => planFor(bad)).toThrow();
    }
  });
});

describe("the limits", () => {
  const order = (spec: string) =>
    spec.split(" ").map((item, index) => ({ clip: `clip-${index}`, kind: item === "g" ? ("general" as const) : ("rawi" as const) }));

  it("allow two clips of one kind in a row but not three", () => {
    expect(MAX_RUN).toBe(2);
    expect(keepsLimits(order("g g r r g r g g r r"))).toBe(true);
    expect(keepsLimits(order("g g g r r g r r g r"))).toBe(false);
  });

  it("never put the two clips of one recording next to each other", () => {
    const apart = [
      { clip: "mixat-test-00163", kind: "general" as const },
      { clip: "mixat-test-01191", kind: "rawi" as const },
      { clip: "mixat-test-00164", kind: "general" as const },
    ];
    expect(keepsLimits(apart)).toBe(true);
    expect(keepsLimits([apart[0], apart[2], apart[1]])).toBe(false);
    expect(keepsLimits([apart[2], apart[0], apart[1]])).toBe(false);
  });
});

describe("the seeded generator", () => {
  it("hashes with FNV-1a", () => {
    expect(hashText("")).toBe(0x811c9dc5);
    expect(hashText("a")).toBe(0xe40c292c);
  });

  it("repeats for one seed and stays between 0 and 1", () => {
    const a = seededRandom("seed");
    const b = seededRandom("seed");
    for (let i = 0; i < 100; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("shuffles without losing or adding items", () => {
    expect(shuffle([1, 2, 3, 4, 5], seededRandom("x")).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

// Taken from the first run of this test, 14 December 2026, and never changed
// after the study starts: a change here means people see other orders.
const PERSON_1: string[] = [
  "00137 rawi",
  "01191 general",
  "00163 general",
  "00087 rawi",
  "00668 rawi",
  "00164 general",
  "00017 general",
  "00994 rawi",
  "01370 general",
  "00943 rawi",
];
const PERSON_2: string[] = [
  "01191 rawi",
  "00994 general",
  "00017 rawi",
  "00943 general",
  "00668 general",
  "01370 rawi",
  "00164 rawi",
  "00137 general",
  "00163 rawi",
  "00087 general",
];

// Person 1's order of question 1's answers, clip by clip in their order,
// printed from the plan on 14 December 2026 and never changed after the study
// starts. Index 0 is the right answer.
const PERSON_1_ANSWERS: number[][] = [
  [3, 1, 2, 0],
  [2, 3, 0, 1],
  [3, 1, 0, 2],
  [3, 1, 0, 2],
  [3, 2, 1, 0],
  [1, 3, 0, 2],
  [3, 2, 1, 0],
  [1, 2, 3, 0],
  [2, 0, 3, 1],
  [1, 3, 0, 2],
];
