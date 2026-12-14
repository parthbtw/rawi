// How long the host's microphone runs before it stops by itself. A talk can
// run well past a Listen session's 30 minutes, so a Majlis gets 2 hours
// (Parth, 14 Dec 2026), and a microphone left on still stops in the end.
// The host page warns HOST_WARN_SECONDS before the stop. Easy to change, but
// the interface text (t.majlis.stopsSoon, t.majlis.stoppedAtLimit) names
// "2 hours", so change it together with HOST_MAX_SECONDS.
export const HOST_MAX_SECONDS = 2 * 60 * 60;
export const HOST_WARN_SECONDS = 5 * 60;

/**
 * Whole minutes left before the microphone stops, for the warning: from
 * HOST_WARN_SECONDS before the stop until the stop itself. Null outside that
 * window. A part of a minute counts as a minute, so the warning never says 0.
 */
export function minutesBeforeStop(
  elapsedSeconds: number,
  maxSeconds: number = HOST_MAX_SECONDS,
  warnSeconds: number = HOST_WARN_SECONDS,
): number | null {
  const left = maxSeconds - elapsedSeconds;
  if (left > warnSeconds || left <= 0) return null;
  return Math.ceil(left / 60);
}
