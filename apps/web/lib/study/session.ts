// One person's run through the listener study, and the only ways it can
// change. Every function returns a new session and leaves the old one as it
// was, so the screen can save each step as it happens.

import { STUDY_VERSION } from "./instrument";
import { type Group, groupOf, optionOrderFor, planFor, PRACTICE_CLIP } from "./plan";
import type { Condition } from "./settings";

export type Scale = 1 | 2 | 3 | 4 | 5;
export type AppLanguage = "en" | "ar";

export type ClipAnswer = {
  clip: string;
  /** The kind of captions shown; the practice clip has its own kind. */
  kind: Condition | "practice";
  /** The bake-off key of the model whose captions were shown; null for practice. */
  model: string | null;
  /** Question 1's answers as shown, by their index in instrument.ts. */
  optionOrder: number[];
  /** How many times Play was pressed. */
  plays: number;
  /** The clip played to its end at least once; the questions open then. */
  heardToEnd: boolean;
  /** The chosen answer to question 1, by its index in instrument.ts. 0 is the right one. */
  gist: number | null;
  understood: Scale | null;
  trust: Scale | null;
  /** The language the questions were shown in when the answers were given. */
  lang: AppLanguage | null;
  /** When Next was pressed. The answers do not change after that. */
  answeredAt: string | null;
};

export type FollowsEmirati = "easily" | "mostly" | "little" | "no";
export type ReadsBetter = "ar" | "en" | "same";

/** Two optional questions about the person. Nothing else about them is asked. */
export type AboutYou = {
  followsEmirati: FollowsEmirati | null;
  readsBetter: ReadsBetter | null;
};

export type Session = {
  /** A random id, so files from several phones can be joined without doubles. */
  id: string;
  studyVersion: number;
  person: number;
  group: Group;
  appLanguage: AppLanguage;
  about: AboutYou;
  startedAt: string;
  updatedAt: string;
  /** Set when the tenth clip is answered. */
  finishedAt: string | null;
  practice: ClipAnswer;
  /** The ten clips, in the order this person sees them. */
  clips: ClipAnswer[];
};

export type Step = { kind: "practice" } | { kind: "clip"; index: number } | { kind: "done" };

export const NO_ABOUT: AboutYou = { followsEmirati: null, readsBetter: null };

function blankAnswer(clip: string, kind: ClipAnswer["kind"], model: string | null, optionOrder: number[]): ClipAnswer {
  return {
    clip,
    kind,
    model,
    optionOrder,
    plays: 0,
    heardToEnd: false,
    gist: null,
    understood: null,
    trust: null,
    lang: null,
    answeredAt: null,
  };
}

export function startSession(input: {
  id: string;
  person: number;
  appLanguage: AppLanguage;
  about: AboutYou;
  now: string;
}): Session {
  const plan = planFor(input.person);
  return {
    id: input.id,
    studyVersion: STUDY_VERSION,
    person: input.person,
    group: groupOf(input.person),
    appLanguage: input.appLanguage,
    about: input.about,
    startedAt: input.now,
    updatedAt: input.now,
    finishedAt: null,
    practice: blankAnswer(PRACTICE_CLIP, "practice", null, optionOrderFor(input.person, PRACTICE_CLIP)),
    clips: plan.map((p) => blankAnswer(p.clip, p.kind, p.model, p.optionOrder)),
  };
}

/** All three answers are given, after the clip was heard to its end. */
export function isAnswered(answer: ClipAnswer): boolean {
  return answer.heardToEnd && answer.gist !== null && answer.understood !== null && answer.trust !== null;
}

/** The session counts only when every clip was answered and the session was finished. */
export function isComplete(session: Session): boolean {
  return (
    session.finishedAt !== null &&
    session.clips.length > 0 &&
    session.clips.every((answer) => isAnswered(answer) && answer.answeredAt !== null)
  );
}

export function currentStep(session: Session): Step {
  if (session.practice.answeredAt === null) return { kind: "practice" };
  const index = session.clips.findIndex((answer) => answer.answeredAt === null);
  return index === -1 ? { kind: "done" } : { kind: "clip", index };
}

/** The answer the person is working on, or null when the session is done. */
export function currentAnswer(session: Session): ClipAnswer | null {
  const step = currentStep(session);
  if (step.kind === "practice") return session.practice;
  if (step.kind === "clip") return session.clips[step.index];
  return null;
}

function changeCurrent(session: Session, now: string, change: (answer: ClipAnswer) => ClipAnswer): Session {
  const step = currentStep(session);
  if (step.kind === "done") return session;
  if (step.kind === "practice") return { ...session, updatedAt: now, practice: change(session.practice) };
  const clips = session.clips.map((answer, index) => (index === step.index ? change(answer) : answer));
  return { ...session, updatedAt: now, clips };
}

export function recordPlay(session: Session, now: string): Session {
  return changeCurrent(session, now, (answer) => ({ ...answer, plays: answer.plays + 1 }));
}

export function recordEnd(session: Session, now: string): Session {
  return changeCurrent(session, now, (answer) => ({ ...answer, heardToEnd: true }));
}

/** Question 1: the index of the chosen answer in instrument.ts. Only once the clip was heard to its end. */
export function chooseGist(session: Session, option: number, lang: AppLanguage, now: string): Session {
  if (!Number.isInteger(option) || option < 0 || option > 3) return session;
  return changeCurrent(session, now, (answer) => (answer.heardToEnd ? { ...answer, gist: option, lang } : answer));
}

export function chooseScale(
  session: Session,
  question: "understood" | "trust",
  value: Scale,
  lang: AppLanguage,
  now: string,
): Session {
  if (![1, 2, 3, 4, 5].includes(value)) return session;
  return changeCurrent(session, now, (answer) =>
    answer.heardToEnd ? { ...answer, [question]: value, lang } : answer,
  );
}

/** Next: keeps the answers of the current clip. The last clip finishes the session. */
export function submitCurrent(session: Session, now: string): Session {
  const answer = currentAnswer(session);
  if (!answer || !isAnswered(answer)) return session;
  const next = changeCurrent(session, now, (a) => ({ ...a, answeredAt: now }));
  return currentStep(next).kind === "done" ? { ...next, finishedAt: now } : next;
}

/** How many of the ten clips are answered. */
export function answeredCount(session: Session): number {
  return session.clips.filter((answer) => answer.answeredAt !== null).length;
}
