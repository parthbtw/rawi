import { describe, expect, it } from "vitest";
import { envelopeFrom, FRAME_SECONDS, loudnessAt } from "@/lib/app/loudness";

describe("loudness envelope", () => {
  it("gives one RMS value per 20 ms frame", () => {
    const rate = 1000;
    const samples = new Float32Array(rate); // one second
    samples.fill(0.5, 0, 500); // loud first half
    const envelope = envelopeFrom(samples, rate);
    expect(envelope.length).toBe(Math.round(1 / FRAME_SECONDS));
    expect(envelope[0]).toBeCloseTo(0.5);
    expect(envelope[envelope.length - 1]).toBe(0);
  });

  it("reads the loudness at a moment and nothing outside the clip", () => {
    const envelope = new Float32Array([0.1, 0.2, 0.3]);
    expect(loudnessAt(envelope, 0)).toBeCloseTo(0.1);
    expect(loudnessAt(envelope, 0.045)).toBeCloseTo(0.3);
    expect(loudnessAt(envelope, 1)).toBe(0);
    expect(loudnessAt(envelope, -1)).toBe(0);
    expect(loudnessAt(envelope, Number.NaN)).toBe(0);
  });
});
