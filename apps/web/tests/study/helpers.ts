// Builders for study sessions in tests. Times are fixed so results repeat.

import {
  chooseGist,
  chooseScale,
  recordEnd,
  recordPlay,
  type Scale,
  type Session,
  startSession,
  submitCurrent,
} from "@/lib/study/session";

export const T0 = "2026-12-17T10:00:00.000Z";

/** The time n minutes after T0. */
export function minutes(n: number): string {
  return new Date(Date.parse(T0) + n * 60_000).toISOString();
}

type Pick = { gist: number; understood: Scale; trust: Scale };

/** Plays, hears and answers the current clip, then presses Next. */
export function answerCurrent(session: Session, pick: Pick, at: string): Session {
  let next = recordPlay(session, at);
  next = recordEnd(next, at);
  next = chooseGist(next, pick.gist, "en", at);
  next = chooseScale(next, "understood", pick.understood, "en", at);
  next = chooseScale(next, "trust", pick.trust, "en", at);
  return submitCurrent(next, at);
}

/**
 * A finished session. pick(clip, kind) gives the answers of each clip; the
 * practice clip is answered wrongly on purpose, since it never counts. The
 * session starts at minute `start` and the ten clips are answered one a
 * minute from minute `clipsAt`, by default right after the practice clip.
 */
export function finishedSession(
  person: number,
  pick: (clip: string, kind: string) => Pick,
  options: { id?: string; start?: number; clipsAt?: number } = {},
): Session {
  const start = options.start ?? 0;
  const clipsAt = options.clipsAt ?? start + 2;
  let session = startSession({
    id: options.id ?? `session-${person}-${start}`,
    person,
    appLanguage: "en",
    about: { followsEmirati: "easily", readsBetter: "ar" },
    now: minutes(start),
  });
  session = answerCurrent(session, { gist: 3, understood: 1, trust: 1 }, minutes(start + 1));
  session.clips.forEach((answer, index) => {
    session = answerCurrent(session, pick(answer.clip, answer.kind), minutes(clipsAt + index));
  });
  return session;
}
