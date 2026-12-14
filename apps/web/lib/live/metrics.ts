// The delay between the end of a phrase and its caption on screen, per
// piece and summed up, so it can be measured on a real phone.

import type { CutReason } from "@/lib/live/cutter";

export type PieceReport = {
  piece: number;
  reason: CutReason;
  // Seconds of audio sent.
  seconds: number;
  // Caption lines that came back.
  lines: number;
  ok: boolean;
  // Milliseconds from the end of the speech in the piece...
  //   ...to the moment the engine decided the phrase had ended,
  pauseWaitMs: number;
  //   ...from that moment to the moment the piece went out,
  queueMs: number | null;
  //   ...from then to the answer (upload, model, download),
  requestMs: number | null;
  //   ...and in all, from the end of the speech to the caption.
  delayMs: number | null;
  attempts: number;
  // The piece waited for the model to wake or for the connection, so its
  // delay says nothing about the normal delay.
  waited: boolean;
};

export type DelaySummary = {
  // Pieces that went through without waiting for a wake or a connection.
  count: number;
  lastMs: number | null;
  medianMs: number | null;
  p90Ms: number | null;
  maxMs: number | null;
  medianPauseWaitMs: number | null;
  medianQueueMs: number | null;
  medianRequestMs: number | null;
  // Pieces that waited, left out of the numbers above.
  waited: number;
};

export function percentile(values: readonly number[], share: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[rank];
}

function present(values: (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null);
}

export function summarise(reports: readonly PieceReport[]): DelaySummary {
  const steady = reports.filter((report) => report.ok && !report.waited);
  const delays = present(steady.map((report) => report.delayMs));
  const last = [...reports].reverse().find((report) => report.ok && report.delayMs !== null);
  return {
    count: delays.length,
    lastMs: last?.delayMs ?? null,
    medianMs: percentile(delays, 0.5),
    p90Ms: percentile(delays, 0.9),
    maxMs: delays.length > 0 ? Math.max(...delays) : null,
    medianPauseWaitMs: percentile(steady.map((report) => report.pauseWaitMs), 0.5),
    medianQueueMs: percentile(present(steady.map((report) => report.queueMs)), 0.5),
    medianRequestMs: percentile(present(steady.map((report) => report.requestMs)), 0.5),
    waited: reports.filter((report) => report.waited).length,
  };
}

export const EMPTY_SUMMARY: DelaySummary = summarise([]);
