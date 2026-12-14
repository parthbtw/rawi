// When each caption word appears. Captions arrive phrase by phrase, and each
// line shows word after word, every word going from blurred to sharp (brief
// Part 4, item 3).
//
// The engine stamps every line with its arrival time (LiveLine.arrivedAt).
// From that, this plans the moment each word starts to sharpen, so that:
// - the words of a line follow one another `gapMs` apart;
// - lines that arrive together follow one another in order;
// - after a burst (the model woke up, or the connection came back) no line
//   waits more than `maxWaitMs` to begin, so the screen catches up;
// - a line that arrived long ago, for example on a screen opened later,
//   is sharp at once.
//
// Times are performance.now() times, like arrivedAt. A word is sharp once
// now >= its start + wordMs. Only opacity and blur change: the line is laid
// out with its full text from the first frame, so a final line never moves
// or changes size. With reduced motion, keep the timing and drop the blur.

export type RevealTiming = {
  // One word going from blurred to sharp (design token motion.captionWord).
  wordMs: number;
  // Delay between words (design token motion.captionWordGap).
  gapMs: number;
  // The longest a line waits for the lines before it to finish.
  maxWaitMs: number;
};

// The design tokens' values on 13 December 2026. The Listen screen passes
// the tokens themselves.
export const DEFAULT_REVEAL: RevealTiming = { wordMs: 180, gapMs: 60, maxWaitMs: 600 };

export type RevealLine = { id: number; text: string; arrivedAt: number };

// The words of a caption as the reveal counts them: split at spaces.
export function captionWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== "");
}

export class CaptionReveal {
  private readonly timing: RevealTiming;
  private readonly plans = new Map<number, readonly number[]>();
  // When the next line may begin: one gap after the last word planned.
  private free = -Infinity;

  constructor(timing: Partial<RevealTiming> = {}) {
    this.timing = { ...DEFAULT_REVEAL, ...timing };
  }

  // When each word of the line starts to sharpen. Ask for the lines in
  // order, oldest first; the answer for a line never changes.
  wordStarts(line: RevealLine): readonly number[] {
    const known = this.plans.get(line.id);
    if (known) return known;
    const count = captionWords(line.text).length;
    const { gapMs, maxWaitMs } = this.timing;
    const begin = Math.min(Math.max(line.arrivedAt, this.free), line.arrivedAt + maxWaitMs);
    const starts = Array.from({ length: count }, (_, i) => begin + i * gapMs);
    this.free = Math.max(this.free, begin + count * gapMs);
    this.plans.set(line.id, starts);
    return starts;
  }

  // When the last word of the line is sharp.
  settledAt(line: RevealLine): number {
    const starts = this.wordStarts(line);
    return (starts.at(-1) ?? line.arrivedAt) + this.timing.wordMs;
  }

  // Forgets every plan, for a new session.
  clear(): void {
    this.plans.clear();
    this.free = -Infinity;
  }
}
