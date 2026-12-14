import type { Segment } from "@/lib/asr/contract";

/**
 * The caption line being spoken at `time`, in seconds: the last line that
 * has started. A line lights at its own start time, never before, and none
 * is lit before the first line starts. Lines are in time order.
 */
export function activeSegmentId(segments: readonly Pick<Segment, "id" | "start">[], time: number): number | null {
  let active: number | null = null;
  for (const segment of segments) {
    if (segment.start <= time) active = segment.id;
    else break;
  }
  return active;
}
