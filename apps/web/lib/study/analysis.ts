// How the result of the listener study is counted. The rules are fixed in
// README.md under "How the result is counted", and tests/study pin them:
//
// - A session counts when all ten clips have all three answers. The practice
//   clip never counts.
// - If one number takes part twice, the first finished session counts and
//   the other is listed as not counted.
// - Main number: right answers to question 1 under each kind of captions,
//   out of the answers given.
// - Per person: right answers under each kind, and how many people had more
//   right with Rawi, more with the general model, or the same.
// - Questions 2 and 3: the average from 1 to 5 under each kind, and how often
//   each answer was given.
// - Every counted answer is kept in the result. Nothing is left out.

import type { Group } from "./plan";
import { type ClipAnswer, isComplete, type Session } from "./session";
import type { Condition } from "./settings";

export type NotCounted = { session: Session; reason: "unfinished" | "repeat" };

export type ScaleSummary = {
  /** The average from 1 to 5, or null with no answers. */
  mean: number | null;
  /** How often each answer from 1 to 5 was given. */
  counts: [number, number, number, number, number];
};

export type KindSummary = {
  right: number;
  answered: number;
  understood: ScaleSummary;
  trust: ScaleSummary;
};

export type PersonSummary = {
  person: number;
  group: Group;
  right: Record<Condition, number>;
  answered: Record<Condition, number>;
  better: Condition | "same";
};

export type CountedAnswer = {
  person: number;
  clip: string;
  kind: Condition;
  right: boolean;
  understood: number;
  trust: number;
};

export type StudyResult = {
  counted: Session[];
  notCounted: NotCounted[];
  byKind: Record<Condition, KindSummary>;
  people: PersonSummary[];
  better: Record<Condition | "same", number>;
  answers: CountedAnswer[];
};

const KINDS: readonly Condition[] = ["general", "rawi"];

function summarise(values: number[]): ScaleSummary {
  const counts: ScaleSummary["counts"] = [0, 0, 0, 0, 0];
  for (const value of values) counts[value - 1] += 1;
  const mean = values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
  return { mean, counts };
}

function byTime(a: Session, b: Session): number {
  const finished = Date.parse(a.finishedAt ?? "") - Date.parse(b.finishedAt ?? "");
  return finished || Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id.localeCompare(b.id);
}

/** Splits the sessions into the ones that count and the ones that do not, with the reason. */
export function sortSessions(sessions: readonly Session[]): { counted: Session[]; notCounted: NotCounted[] } {
  const notCounted: NotCounted[] = [];
  const finished: Session[] = [];
  for (const session of sessions) {
    if (isComplete(session)) finished.push(session);
    else notCounted.push({ session, reason: "unfinished" });
  }
  const counted: Session[] = [];
  const seen = new Set<number>();
  for (const session of [...finished].sort(byTime)) {
    if (seen.has(session.person)) {
      notCounted.push({ session, reason: "repeat" });
    } else {
      seen.add(session.person);
      counted.push(session);
    }
  }
  counted.sort((a, b) => a.person - b.person);
  return { counted, notCounted };
}

export function analyse(sessions: readonly Session[]): StudyResult {
  const { counted, notCounted } = sortSessions(sessions);
  const answers: CountedAnswer[] = [];
  const people: PersonSummary[] = [];
  for (const session of counted) {
    const right: Record<Condition, number> = { general: 0, rawi: 0 };
    const answered: Record<Condition, number> = { general: 0, rawi: 0 };
    for (const answer of session.clips as (ClipAnswer & { kind: Condition })[]) {
      const isRight = answer.gist === 0;
      answered[answer.kind] += 1;
      if (isRight) right[answer.kind] += 1;
      answers.push({
        person: session.person,
        clip: answer.clip,
        kind: answer.kind,
        right: isRight,
        understood: answer.understood as number,
        trust: answer.trust as number,
      });
    }
    const better = right.rawi > right.general ? "rawi" : right.general > right.rawi ? "general" : "same";
    people.push({ person: session.person, group: session.group, right, answered, better });
  }
  const byKind = Object.fromEntries(
    KINDS.map((kind) => {
      const mine = answers.filter((answer) => answer.kind === kind);
      return [
        kind,
        {
          right: mine.filter((answer) => answer.right).length,
          answered: mine.length,
          understood: summarise(mine.map((answer) => answer.understood)),
          trust: summarise(mine.map((answer) => answer.trust)),
        },
      ];
    }),
  ) as Record<Condition, KindSummary>;
  const better = { general: 0, rawi: 0, same: 0 };
  for (const person of people) better[person.better] += 1;
  return { counted, notCounted, byKind, people, better, answers };
}

/** An average with one decimal, as shown on the results page. */
export function formatMean(mean: number | null): string {
  return mean === null ? "" : (Math.round(mean * 10) / 10).toFixed(1);
}
