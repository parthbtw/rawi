import { describe, expect, it } from "vitest";
import { percentile, summarise, type PieceReport } from "@/lib/live/metrics";

function report(delayMs: number | null, extra: Partial<PieceReport> = {}): PieceReport {
  return {
    piece: 0,
    reason: "pause",
    seconds: 2,
    lines: 1,
    ok: true,
    pauseWaitMs: 500,
    queueMs: 0,
    requestMs: delayMs === null ? null : delayMs - 500,
    delayMs,
    attempts: 1,
    waited: false,
    ...extra,
  };
}

describe("summarise", () => {
  it("leaves out pieces that waited for a wake or the connection, and failed ones", () => {
    const summary = summarise([
      report(600),
      report(9_000, { waited: true }),
      report(700),
      report(null, { ok: false }),
      report(800),
    ]);
    expect(summary).toMatchObject({
      count: 3,
      lastMs: 800,
      medianMs: 700,
      maxMs: 800,
      medianPauseWaitMs: 500,
      medianQueueMs: 0,
      medianRequestMs: 200,
      waited: 1,
    });
  });

  it("is empty before any piece", () => {
    expect(summarise([])).toMatchObject({ count: 0, medianMs: null, p90Ms: null, maxMs: null });
  });
});

describe("percentile", () => {
  it("takes the nearest rank, so the slowest 1 in 10 of ten pieces is the ninth", () => {
    const ten = [10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
    expect(percentile(ten, 0.9)).toBe(9);
    expect(percentile(ten, 0.5)).toBe(5);
    expect(percentile([5], 0.9)).toBe(5);
    expect(percentile([], 0.5)).toBeNull();
  });
});
