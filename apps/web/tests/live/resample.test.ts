import { describe, expect, it } from "vitest";
import { Resampler, lowPassFilter } from "@/lib/live/resample";
import { inChunks, rms, sine } from "./audio";

function run(input: Float32Array, from: number, to: number, chunk = 0): Float32Array {
  const resampler = new Resampler(from, to);
  const parts: Float32Array[] = [];
  if (chunk > 0) inChunks(input, chunk, (part) => parts.push(resampler.push(part)));
  else parts.push(resampler.push(input));
  parts.push(resampler.flush());
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function db(ratio: number): number {
  return 20 * Math.log10(ratio);
}

describe("Resampler", () => {
  for (const rate of [48_000, 44_100, 96_000, 22_050]) {
    it(`makes 16 kHz from ${rate} Hz with the right length`, () => {
      const input = sine(2, 440, rate);
      const out = run(input, rate, 16_000);
      expect(out.length).toBe(Math.ceil((input.length * 16_000) / rate));
    });

    it(`keeps speech frequencies at ${rate} Hz within a tenth of a dB`, () => {
      for (const hz of [200, 1_000, 3_000, 6_000]) {
        const out = run(sine(1, hz, rate, 0.5), rate, 16_000);
        // Skip the edges, where the filter sees the stream start and end.
        const middle = rms(out, 2_000, out.length - 2_000);
        expect(Math.abs(db(middle / (0.5 / Math.SQRT2)))).toBeLessThan(0.1);
      }
    });

    it(`removes sound above 8 kHz at ${rate} Hz instead of folding it back`, () => {
      // 12 kHz would come back as a false 4 kHz tone without the filter.
      for (const hz of [9_500, 12_000, 15_000].filter((hz) => hz < rate / 2)) {
        const out = run(sine(1, hz, rate, 0.5), rate, 16_000);
        const middle = rms(out, 2_000, out.length - 2_000);
        expect(db(middle / (0.5 / Math.SQRT2))).toBeLessThan(-60);
      }
    });
  }

  it("gives the same samples whatever the chunk size", () => {
    const input = sine(1.5, 523, 44_100);
    const whole = run(input, 44_100, 16_000);
    for (const chunk of [128, 441, 1_000, 4_096]) {
      const chunked = run(input, 44_100, 16_000, chunk);
      expect(chunked.length).toBe(whole.length);
      let worst = 0;
      for (let i = 0; i < whole.length; i += 1) {
        worst = Math.max(worst, Math.abs(whole[i] - chunked[i]));
      }
      expect(worst).toBeLessThan(1e-6);
    }
  });

  it("keeps the timing: a click stays where it was", () => {
    const input = new Float32Array(48_000);
    input[24_000] = 1;
    const out = run(input, 48_000, 16_000);
    let peak = 0;
    for (let i = 1; i < out.length; i += 1) if (out[i] > out[peak]) peak = i;
    expect(peak).toBe(8_000);
  });

  it("passes 16 kHz through untouched", () => {
    const input = sine(0.5, 300, 16_000);
    const out = run(input, 16_000, 16_000);
    expect(Array.from(out)).toEqual(Array.from(input));
  });

  it("raises a lower rate without a filter", () => {
    expect(lowPassFilter(8_000, 16_000)).toBeNull();
    const out = run(sine(1, 500, 8_000, 0.5), 8_000, 16_000);
    expect(out.length).toBe(16_000);
    const middle = rms(out, 1_000, out.length - 1_000);
    expect(Math.abs(db(middle / (0.5 / Math.SQRT2)))).toBeLessThan(0.5);
  });

  it("refuses a rate of zero", () => {
    expect(() => new Resampler(0, 16_000)).toThrow();
  });
});
