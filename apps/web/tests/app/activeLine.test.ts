import { describe, expect, it } from "vitest";
import { activeSegmentId } from "@/lib/app/activeLine";

const lines = [
  { id: 0, start: 1, end: 2.5 },
  { id: 1, start: 3, end: 4 },
  { id: 2, start: 4, end: 6 },
];

describe("the line being spoken", () => {
  it("lights a line at its own start time, never before", () => {
    expect(activeSegmentId(lines, 0)).toBeNull();
    expect(activeSegmentId(lines, 0.99)).toBeNull();
    expect(activeSegmentId(lines, 1)).toBe(0);
    expect(activeSegmentId(lines, 2.99)).toBe(0);
    expect(activeSegmentId(lines, 3)).toBe(1);
    expect(activeSegmentId(lines, 3.999)).toBe(1);
    expect(activeSegmentId(lines, 4)).toBe(2);
  });

  it("keeps the last line lit through a pause and after the end", () => {
    expect(activeSegmentId(lines, 2.75)).toBe(0);
    expect(activeSegmentId(lines, 60)).toBe(2);
    expect(activeSegmentId([], 5)).toBeNull();
  });
});
