// Reads the diamond's angle from a loudness curve made by scripts/envelope.py.

export type Envelope = { rate: number; seconds: number; angle: number[] };

/**
 * Angle of the diamond at `clipTime` seconds into the recording. Outside
 * [from, to] the voice is not playing, and the diamond is flat; the edges are
 * eased over 0.12 s so it folds instead of snapping.
 */
export function envelopeAngle(env: Envelope, clipTime: number, from = 0, to = Infinity): number {
  const end = Math.min(to, env.seconds);
  if (clipTime <= from || clipTime >= end) return 0;
  const pos = clipTime * env.rate;
  const i = Math.floor(pos);
  const a = env.angle[Math.min(i, env.angle.length - 1)] ?? 0;
  const b = env.angle[Math.min(i + 1, env.angle.length - 1)] ?? 0;
  const v = a + (b - a) * (pos - i);
  const edge = Math.min(1, (clipTime - from) / 0.12, (end - clipTime) / 0.12);
  return v * Math.max(0, edge);
}
