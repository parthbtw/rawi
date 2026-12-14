import { describe, expect, it } from "vitest";
import { STUDY_VERSION } from "@/lib/study/instrument";
import { planFor, PRACTICE_CLIP } from "@/lib/study/plan";
import {
  answeredCount,
  chooseGist,
  chooseScale,
  currentAnswer,
  currentStep,
  isComplete,
  NO_ABOUT,
  recordEnd,
  recordPlay,
  startSession,
  submitCurrent,
} from "@/lib/study/session";
import { answerCurrent, finishedSession, minutes, T0 } from "./helpers";

const fresh = () => startSession({ id: "session-test-1", person: 3, appLanguage: "ar", about: NO_ABOUT, now: T0 });
const ok = { gist: 0, understood: 4, trust: 5 } as const;

describe("a study session", () => {
  it("starts with the practice clip and the person's plan", () => {
    const session = fresh();
    expect(session.studyVersion).toBe(STUDY_VERSION);
    expect(session.group).toBe("A");
    expect(session.appLanguage).toBe("ar");
    expect(session.practice.clip).toBe(PRACTICE_CLIP);
    expect(session.practice.kind).toBe("practice");
    expect(session.practice.model).toBeNull();
    expect(session.clips.map((a) => a.clip)).toEqual(planFor(3).map((p) => p.clip));
    expect(session.clips.map((a) => a.model)).toEqual(planFor(3).map((p) => p.model));
    expect(currentStep(session)).toEqual({ kind: "practice" });
    expect(session.finishedAt).toBeNull();
  });

  it("opens the questions only once the clip was heard to its end", () => {
    let session = recordPlay(fresh(), minutes(1));
    expect(session.practice.plays).toBe(1);
    session = chooseGist(session, 0, "en", minutes(1));
    session = chooseScale(session, "trust", 4, "en", minutes(1));
    expect(session.practice.gist).toBeNull();
    expect(session.practice.trust).toBeNull();
    session = recordEnd(session, minutes(2));
    session = chooseGist(session, 2, "en", minutes(2));
    expect(session.practice.gist).toBe(2);
    expect(session.practice.lang).toBe("en");
  });

  it("does not move on until all three questions are answered", () => {
    let session = recordEnd(fresh(), minutes(1));
    session = chooseGist(session, 1, "en", minutes(1));
    session = chooseScale(session, "understood", 3, "en", minutes(1));
    expect(submitCurrent(session, minutes(2))).toBe(session);
    session = chooseScale(session, "trust", 2, "en", minutes(2));
    session = submitCurrent(session, minutes(3));
    expect(session.practice.answeredAt).toBe(minutes(3));
    expect(currentStep(session)).toEqual({ kind: "clip", index: 0 });
  });

  it("ignores answers that are not on the scale", () => {
    const session = recordEnd(fresh(), minutes(1));
    expect(chooseGist(session, 4, "en", minutes(1))).toBe(session);
    expect(chooseGist(session, -1, "en", minutes(1))).toBe(session);
    expect(chooseScale(session, "trust", 6 as never, "en", minutes(1))).toBe(session);
  });

  it("goes through the ten clips in the planned order and finishes on the last", () => {
    let session = answerCurrent(fresh(), ok, minutes(1));
    const order = planFor(3).map((p) => p.clip);
    for (let index = 0; index < 10; index += 1) {
      expect(currentStep(session)).toEqual({ kind: "clip", index });
      expect(currentAnswer(session)?.clip).toBe(order[index]);
      expect(isComplete(session)).toBe(false);
      session = answerCurrent(session, ok, minutes(2 + index));
    }
    expect(currentStep(session)).toEqual({ kind: "done" });
    expect(currentAnswer(session)).toBeNull();
    expect(session.finishedAt).toBe(minutes(11));
    expect(answeredCount(session)).toBe(10);
    expect(isComplete(session)).toBe(true);
  });

  it("keeps the answers of a passed clip as they were", () => {
    const session = finishedSession(2, () => ok);
    const before = JSON.stringify(session);
    expect(JSON.stringify(chooseGist(session, 3, "en", minutes(99)))).toBe(before);
    expect(JSON.stringify(recordPlay(session, minutes(99)))).toBe(before);
  });
});
