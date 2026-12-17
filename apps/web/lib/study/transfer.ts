// The answers file: how the answers of one phone leave it, and how the files
// of several phones are read back and joined. A file is read strictly: one
// session that does not fit the plan stops the whole file, so a damaged or
// edited file can never change the count without anyone noticing.

import { STUDY_VERSION } from "./instrument";
import { groupOf, isPersonNumber, kindOf, modelOf, PRACTICE_CLIP, STUDY_CLIPS } from "./plan";
import type { ClipAnswer, Session } from "./session";

export const ANSWERS_KIND = "rawi-study-answers";
export const RESULT_KIND = "rawi-study-result";

/** What one phone shares: every session kept on it. */
export type AnswersFile = {
  kind: typeof ANSWERS_KIND;
  studyVersion: number;
  exportedAt: string;
  sessions: Session[];
};

/** The joined answers of every phone, committed as lib/study/result.json. */
export type ResultFile = {
  kind: typeof RESULT_KIND;
  studyVersion: number;
  /** When the files were joined; null until the study has run. */
  joinedAt: string | null;
  sessions: Session[];
};

export type ReadResult = { ok: true; sessions: Session[] } | { ok: false; problem: string };

export function makeAnswersFile(sessions: readonly Session[], now: string): AnswersFile {
  return { kind: ANSWERS_KIND, studyVersion: STUDY_VERSION, exportedAt: now, sessions: [...sessions] };
}

export function makeResultFile(sessions: readonly Session[], now: string): ResultFile {
  return { kind: RESULT_KIND, studyVersion: STUDY_VERSION, joinedAt: now, sessions: [...sessions] };
}

/** A file name with the date and time, such as rawi-study-answers-2026-12-17-1530.json. */
export function answersFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `rawi-study-answers-${stamp}.json`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
const isTimeOrNull = (value: unknown) => value === null || isTime(value);
const isScaleOrNull = (value: unknown) => value === null || [1, 2, 3, 4, 5].includes(value as number);

function isPermutation(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    [...value].sort().every((item, index) => item === index)
  );
}

/** Checks one answer against what the plan allows. Returns a problem, or null. */
function answerProblem(value: unknown, expect: { clip?: string; kind: ClipAnswer["kind"]; model: string | null }): string | null {
  if (!isRecord(value)) return "an answer is not an object";
  if (typeof value.clip !== "string") return "an answer has no clip";
  if (expect.clip !== undefined && value.clip !== expect.clip) return `${value.clip} is not the expected clip`;
  if (value.kind !== expect.kind) return `${value.clip} has the wrong kind of captions`;
  if (value.model !== expect.model) return `${value.clip} names another model`;
  if (!isPermutation(value.optionOrder)) return `${value.clip} has a broken answer order`;
  if (typeof value.plays !== "number" || !Number.isInteger(value.plays) || value.plays < 0) return `${value.clip} has a broken play count`;
  if (typeof value.heardToEnd !== "boolean") return `${value.clip} does not say whether it was heard`;
  if (!(value.gist === null || [0, 1, 2, 3].includes(value.gist as number))) return `${value.clip} has a broken answer 1`;
  if (!isScaleOrNull(value.understood) || !isScaleOrNull(value.trust)) return `${value.clip} has a broken answer 2 or 3`;
  if (!(value.lang === null || value.lang === "en" || value.lang === "ar")) return `${value.clip} has a broken language`;
  if (!isTimeOrNull(value.answeredAt)) return `${value.clip} has a broken time`;
  const answered = value.gist !== null && value.understood !== null && value.trust !== null;
  if (value.answeredAt !== null && !(answered && value.heardToEnd)) return `${value.clip} was passed without all answers`;
  if ((value.gist !== null || value.understood !== null || value.trust !== null) && !value.heardToEnd) {
    return `${value.clip} has answers before it was heard`;
  }
  return null;
}

/** Checks one session against the plan. Returns the session, or a problem in plain words. */
export function checkSession(value: unknown): { session: Session } | { problem: string } {
  if (!isRecord(value)) return { problem: "a session is not an object" };
  const id = typeof value.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(value.id) ? value.id : null;
  if (!id) return { problem: "a session has no id" };
  const where = (text: string) => ({ problem: `session ${id}: ${text}` });
  if (value.studyVersion !== STUDY_VERSION) return where(`it belongs to study version ${String(value.studyVersion)}`);
  if (!isPersonNumber(value.person)) return where("it has no person number");
  const person = value.person;
  if (value.group !== groupOf(person)) return where("its group does not match its number");
  if (value.appLanguage !== "en" && value.appLanguage !== "ar") return where("it has no app language");
  if (!isRecord(value.about)) return where("it has no about-you answers");
  const follows = value.about.followsEmirati;
  const reads = value.about.readsBetter;
  if (!(follows === null || ["easily", "mostly", "little", "no"].includes(follows as string))) return where("a broken about-you answer");
  if (!(reads === null || ["ar", "en", "same"].includes(reads as string))) return where("a broken about-you answer");
  if (!isTime(value.startedAt) || !isTime(value.updatedAt) || !isTimeOrNull(value.finishedAt)) return where("a broken time");
  const practiceProblem = answerProblem(value.practice, { clip: PRACTICE_CLIP, kind: "practice", model: null });
  if (practiceProblem) return where(practiceProblem);
  if (!Array.isArray(value.clips) || value.clips.length !== STUDY_CLIPS.length) return where("it does not have the ten clips");
  const seen = new Set<string>();
  for (const answer of value.clips) {
    const clip = isRecord(answer) && typeof answer.clip === "string" ? answer.clip : "";
    const drawIndex = STUDY_CLIPS.indexOf(clip);
    if (drawIndex === -1) return where(`${clip || "a clip"} is not a study clip`);
    if (seen.has(clip)) return where(`${clip} is there twice`);
    seen.add(clip);
    const kind = kindOf(person, drawIndex);
    const problem = answerProblem(answer, { kind, model: modelOf(kind) });
    if (problem) return where(problem);
  }
  if (value.finishedAt !== null && (value.clips as ClipAnswer[]).some((answer) => answer.answeredAt === null)) {
    return where("it is marked finished with clips unanswered");
  }
  return { session: value as Session };
}

/** Reads the text of an answers file or a result file. */
export function readAnswersFile(text: string): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, problem: "This is not a study answers file." };
  }
  if (!isRecord(data) || (data.kind !== ANSWERS_KIND && data.kind !== RESULT_KIND)) {
    return { ok: false, problem: "This is not a study answers file." };
  }
  if (data.studyVersion !== STUDY_VERSION) {
    return { ok: false, problem: `This file belongs to study version ${String(data.studyVersion)}.` };
  }
  if (!Array.isArray(data.sessions)) return { ok: false, problem: "This file has no sessions." };
  const sessions: Session[] = [];
  for (const value of data.sessions) {
    const checked = checkSession(value);
    if ("problem" in checked) return { ok: false, problem: `This file cannot be used: ${checked.problem}.` };
    sessions.push(checked.session);
  }
  return { ok: true, sessions };
}

/** How far a copy of a session got: a finished copy wins, then the later one. */
function progressOf(session: Session): [number, number, string] {
  const answered = session.clips.filter((answer) => answer.answeredAt !== null).length;
  return [session.finishedAt ? 1 : 0, answered, session.updatedAt];
}

function isAhead(a: Session, b: Session): boolean {
  const [fa, na, ua] = progressOf(a);
  const [fb, nb, ub] = progressOf(b);
  if (fa !== fb) return fa > fb;
  if (na !== nb) return na > nb;
  return Date.parse(ua) > Date.parse(ub);
}

/**
 * Joins the sessions of several files. A session shared by two files (the
 * same phone shared twice) is kept once, in its furthest copy. The order is
 * by start time, so the same files always give the same list.
 */
export function mergeSessions(...lists: readonly (readonly Session[])[]): Session[] {
  const byId = new Map<string, Session>();
  for (const list of lists) {
    for (const session of list) {
      const known = byId.get(session.id);
      if (!known || isAhead(session, known)) byId.set(session.id, session);
    }
  }
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id.localeCompare(b.id),
  );
}
