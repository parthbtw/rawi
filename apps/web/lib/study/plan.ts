// Who sees what in the listener study: each person's group, the kind of
// captions on each clip, the order of the clips and the order of the answers
// to question 1. Everything follows from the person's number, so the same
// number gets the same plan on any phone. The rules are in README.md under
// "Who sees what".

import draw from "./draw.json";
import { STUDY_VERSION } from "./instrument";
import { type Condition, GENERAL_MODEL, RAWI_MODEL } from "./settings";

/** The practice clip: the synthetic heritage clip of the clip page. */
export const PRACTICE_CLIP = "heritage-2";

/** The ten clips of the draw, in the order of the draw. */
export const STUDY_CLIPS: readonly string[] = draw.chosen;

/** Clips that are never shown one right after the other (same recording). */
export const KEEP_APART: readonly (readonly [string, string])[] = [["mixat-test-00163", "mixat-test-00164"]];

/** At most this many clips in a row carry the same kind of captions. */
export const MAX_RUN = 2;

/** People are numbered from 1. Two digits are enough for any group. */
export const LAST_PERSON = 99;

export type Group = "A" | "B";

export type PlannedClip = {
  clip: string;
  kind: Condition;
  /** The bake-off key of the model whose captions are shown. */
  model: string;
  /** Question 1's answers as shown, by their index in instrument.ts. Index 0 is the right one. */
  optionOrder: number[];
};

export function isPersonNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= LAST_PERSON;
}

/** Odd numbers are group A, even numbers group B. */
export function groupOf(person: number): Group {
  return person % 2 === 1 ? "A" : "B";
}

/**
 * Group A sees clips 1 to 5 of the draw with the general model's captions and
 * clips 6 to 10 with Rawi's. Group B sees the reverse.
 */
export function kindOf(person: number, drawIndex: number): Condition {
  const firstHalf = drawIndex < STUDY_CLIPS.length / 2;
  return (groupOf(person) === "A") === firstHalf ? "general" : "rawi";
}

export function modelOf(kind: Condition): string {
  return kind === "general" ? GENERAL_MODEL.key : RAWI_MODEL.key;
}

/** The 32 bit FNV-1a hash of a text. */
export function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers. */
export function seededRandom(seed: string): () => number {
  let state = hashText(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher and Yates' shuffle, driven by the given generator. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** True when an order keeps both limits of the plan. */
export function keepsLimits(order: readonly { clip: string; kind: Condition }[]): boolean {
  let run = 1;
  for (let i = 1; i < order.length; i += 1) {
    run = order[i].kind === order[i - 1].kind ? run + 1 : 1;
    if (run > MAX_RUN) return false;
    const pair = [order[i - 1].clip, order[i].clip];
    if (KEEP_APART.some(([a, b]) => pair.includes(a) && pair.includes(b))) return false;
  }
  return true;
}

/** The order in which one person sees the four answers to question 1 of a clip. */
export function optionOrderFor(person: number, clip: string): number[] {
  return shuffle([0, 1, 2, 3], seededRandom(`rawi-study-v${STUDY_VERSION}:answers:${person}:${clip}`));
}

/** One person's ten clips, in the order they see them. */
export function planFor(person: number): PlannedClip[] {
  if (!isPersonNumber(person)) throw new Error(`${person} is not a person number from 1 to ${LAST_PERSON}.`);
  const clips = STUDY_CLIPS.map((clip, index) => ({ clip, kind: kindOf(person, index) }));
  const random = seededRandom(`rawi-study-v${STUDY_VERSION}:order:${person}`);
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const order = shuffle(clips, random);
    if (keepsLimits(order)) {
      return order.map(({ clip, kind }) => ({
        clip,
        kind,
        model: modelOf(kind),
        optionOrder: optionOrderFor(person, clip),
      }));
    }
  }
  throw new Error("No order keeps the limits of the plan.");
}
