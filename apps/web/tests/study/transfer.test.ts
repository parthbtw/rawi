import { beforeEach, describe, expect, it } from "vitest";
import { STUDY_VERSION } from "@/lib/study/instrument";
import { type Session, startSession, NO_ABOUT } from "@/lib/study/session";
import { browserStorage, readSessions, STORAGE_KEY, UNREADABLE_KEY, writeSession } from "@/lib/study/storage";
import {
  ANSWERS_KIND,
  answersFileName,
  checkSession,
  makeAnswersFile,
  makeResultFile,
  mergeSessions,
  readAnswersFile,
  RESULT_KIND,
} from "@/lib/study/transfer";
import { answerCurrent, finishedSession, minutes } from "./helpers";

const ok = { gist: 0, understood: 4, trust: 4 } as const;
const toText = (sessions: Session[]) => JSON.stringify(makeAnswersFile(sessions, minutes(60)));
/** A deep copy that a test may damage. */
const copy = (session: Session) => JSON.parse(JSON.stringify(session)) as Session;

describe("the answers file", () => {
  it("reads back every session it holds", () => {
    const sessions = [finishedSession(1, () => ok), finishedSession(2, () => ok)];
    const file = makeAnswersFile(sessions, minutes(60));
    expect(file.kind).toBe(ANSWERS_KIND);
    expect(file.studyVersion).toBe(STUDY_VERSION);
    expect(readAnswersFile(JSON.stringify(file))).toEqual({ ok: true, sessions });
  });

  it("reads the joined result file too", () => {
    const sessions = [finishedSession(1, () => ok)];
    const file = makeResultFile(sessions, minutes(60));
    expect(file.kind).toBe(RESULT_KIND);
    expect(readAnswersFile(JSON.stringify(file))).toEqual({ ok: true, sessions });
  });

  it("keeps an unfinished session, which the count leaves out", () => {
    const unfinished = answerCurrent(
      startSession({ id: "session-unfinished", person: 4, appLanguage: "en", about: NO_ABOUT, now: minutes(0) }),
      ok,
      minutes(1),
    );
    expect(readAnswersFile(toText([unfinished]))).toEqual({ ok: true, sessions: [unfinished] });
  });

  it("refuses files that are not study answers", () => {
    expect(readAnswersFile("not json").ok).toBe(false);
    expect(readAnswersFile(JSON.stringify({ kind: "something else", sessions: [] })).ok).toBe(false);
    expect(readAnswersFile(JSON.stringify({ kind: ANSWERS_KIND, studyVersion: 2, sessions: [] }))).toEqual({
      ok: false,
      problem: "This file belongs to study version 2.",
    });
  });

  const damages: [string, (s: Session) => void][] = [
    ["a clip shown with the other kind of captions", (s) => {
      s.clips[0].kind = s.clips[0].kind === "rawi" ? "general" : "rawi";
    }],
    ["a model that is not the setting's", (s) => {
      s.clips[0].model = "whisper-large-v3";
    }],
    ["a clip that is not in the study", (s) => {
      s.clips[0].clip = "mixat-test-00564";
    }],
    ["a clip there twice", (s) => {
      s.clips[1] = { ...s.clips[0] };
    }],
    ["a missing clip", (s) => {
      s.clips.pop();
    }],
    ["a number outside 1 to 99", (s) => {
      s.person = 0;
    }],
    ["a group that does not match the number", (s) => {
      s.group = s.group === "A" ? "B" : "A";
    }],
    ["a clip passed before it was heard to its end", (s) => {
      s.clips[0].heardToEnd = false;
    }],
    ["a clip passed with an answer missing", (s) => {
      s.clips[0].trust = null;
    }],
    ["an answer 1 that is not one of the four answers", (s) => {
      (s.clips[0] as { gist: number }).gist = 4;
    }],
    ["a session id with other characters", (s) => {
      s.id = "session 3!";
    }],
    ["a session id that is too short", (s) => {
      s.id = "s-3";
    }],
    ["an answer outside the scale", (s) => {
      (s.clips[0] as { trust: number }).trust = 6;
    }],
    ["a broken answer order", (s) => {
      s.clips[0].optionOrder = [0, 0, 1, 2];
    }],
    ["a finished session with a clip left open", (s) => {
      s.clips[9].answeredAt = null;
    }],
    ["a practice clip that is not the practice clip", (s) => {
      s.practice.clip = "heritage-1";
    }],
    ["another study version", (s) => {
      s.studyVersion = 2;
    }],
  ];

  it.each(damages)("refuses the whole file for %s", (_, damage) => {
    const good = finishedSession(1, () => ok);
    const bad = copy(finishedSession(3, () => ok));
    damage(bad);
    const read = readAnswersFile(toText([good, bad]));
    expect(read.ok).toBe(false);
    expect(checkSession(good)).toEqual({ session: good });
  });

  it("refuses answers given to a clip that was not heard to its end", () => {
    // An unfinished session, so only the check on hearing can refuse it.
    const stopped = answerCurrent(
      startSession({ id: "session-stopped", person: 3, appLanguage: "en", about: NO_ABOUT, now: minutes(0) }),
      ok,
      minutes(1),
    );
    expect(readAnswersFile(toText([stopped])).ok).toBe(true);
    const bad = copy(stopped);
    bad.clips[0].gist = 0;
    expect(bad.clips[0].heardToEnd).toBe(false);
    expect(bad.clips[0].answeredAt).toBeNull();
    expect(readAnswersFile(toText([bad]))).toEqual({
      ok: false,
      problem: `This file cannot be used: session session-stopped: ${bad.clips[0].clip} has answers before it was heard.`,
    });
  });

  it("names the file with the date and time", () => {
    expect(answersFileName(new Date(2026, 11, 17, 9, 5))).toBe("rawi-study-answers-2026-12-17-0905.json");
  });
});

describe("joining files", () => {
  it("keeps a session shared twice once, in its furthest copy", () => {
    const start = startSession({ id: "session-shared", person: 5, appLanguage: "en", about: NO_ABOUT, now: minutes(0) });
    const early = answerCurrent(start, ok, minutes(1));
    const done = finishedSession(5, () => ok, { id: "session-shared" });
    expect(mergeSessions([early], [done])).toEqual([done]);
    expect(mergeSessions([done], [early])).toEqual([done]);
  });

  it("orders the joined sessions by start time", () => {
    const later = finishedSession(2, () => ok, { start: 30 });
    const sooner = finishedSession(1, () => ok, { start: 0 });
    expect(mergeSessions([later], [sooner]).map((s) => s.person)).toEqual([1, 2]);
  });
});

describe("answers kept on the phone", () => {
  beforeEach(() => window.localStorage.clear());

  it("saves a session and reads it back, replacing its older copy", () => {
    const storage = browserStorage();
    expect(storage).not.toBeNull();
    const start = startSession({ id: "session-phone", person: 1, appLanguage: "en", about: NO_ABOUT, now: minutes(0) });
    expect(writeSession(storage, start)).toBe(true);
    const later = answerCurrent(start, ok, minutes(1));
    expect(writeSession(storage, later)).toBe(true);
    expect(readSessions(storage)).toEqual([later]);
  });

  it("keeps entries it cannot read", () => {
    const storage = browserStorage();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: [{ something: "else" }] }));
    const session = finishedSession(1, () => ok);
    writeSession(storage, session);
    expect(readSessions(storage)).toEqual([session]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}").sessions).toHaveLength(2);
  });

  it("moves a broken entry aside instead of deleting it", () => {
    const storage = browserStorage();
    window.localStorage.setItem(STORAGE_KEY, "{broken");
    expect(readSessions(storage)).toEqual([]);
    writeSession(storage, finishedSession(1, () => ok));
    expect(window.localStorage.getItem(UNREADABLE_KEY)).toBe("{broken");
    expect(readSessions(storage)).toHaveLength(1);
  });

  it("reads nothing and saves nothing without storage", () => {
    expect(readSessions(null)).toEqual([]);
    expect(writeSession(null, finishedSession(1, () => ok))).toBe(false);
  });
});
