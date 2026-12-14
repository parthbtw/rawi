import { describe, expect, it } from "vitest";
import type { HeardLine } from "@/lib/live";
import { wavBlob } from "@/lib/live/wav";
import { CARD_SECONDS, CARD_TAIL_SECONDS, cardEnd, cardLines, cardPart } from "../../app/listen/card";
import { decodeWav } from "../../e2e/wav";

const RATE = 16_000;

function heard(id: number, start: number, end: number, text = `سطر ${id}`): HeardLine {
  return { id, start, end, text };
}

// A WAV whose sample n holds n, so a cut shows where it was made.
function recording(seconds: number): Blob {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i += 1) samples[i] = ((i % 1000) + 1) / 32_768;
  return wavBlob(samples, RATE);
}

describe("cardEnd", () => {
  it("ends half a second after the last whole line", () => {
    expect(cardEnd([heard(0, 0.5, 3), heard(1, 3.4, 7.25)], 20)).toBeCloseTo(7.25 + CARD_TAIL_SECONDS, 9);
  });

  it("never goes past the audio kept or the card's minute", () => {
    expect(cardEnd([heard(0, 0.5, 9.8)], 10)).toBe(10);
    expect(cardEnd([heard(0, 0.5, 30), heard(1, 30, 59.9), heard(2, 60, 64)], 120)).toBe(CARD_SECONDS);
  });

  it("leaves out lines that end after the kept audio, and empty lines", () => {
    expect(cardEnd([heard(0, 1, 4), heard(1, 5, 12), heard(2, 4, 8, "  ")], 10)).toBeCloseTo(4.5, 9);
    expect(cardEnd([heard(0, 1, 12)], 10)).toBeNull();
    expect(cardEnd([], 10)).toBeNull();
  });
});

describe("cardLines", () => {
  it("keeps the whole lines up to the card's end, without empty ones", () => {
    const lines = [heard(0, 0.5, 3), heard(1, 3, 3.2, " "), heard(2, 3.4, 7), heard(3, 50, 61)];
    expect(cardLines(lines, 70).map((line) => line.id)).toEqual([0, 2]);
    expect(cardLines([heard(0, 1, 12)], 10)).toEqual([]);
  });
});

describe("cardPart", () => {
  it("cuts the recording at the card's end and fixes the WAV sizes", async () => {
    const part = await cardPart([heard(0, 0.4, 2), heard(1, 2.5, 4)], recording(9));
    expect(part).not.toBeNull();
    const { lines, audio, seconds } = part as NonNullable<typeof part>;
    expect(lines.map((line) => line.id)).toEqual([0, 1]);
    expect(seconds).toBeCloseTo(4.5, 9);
    const wav = decodeWav(Buffer.from(await audio.arrayBuffer()));
    expect(wav.sampleRate).toBe(RATE);
    expect(wav.samples.length).toBe(4.5 * RATE);
    const bytes = new DataView(await audio.arrayBuffer());
    expect(bytes.getUint32(4, true)).toBe(audio.size - 8);
    expect(bytes.getUint32(40, true)).toBe(audio.size - 44);
    expect(audio.type).toBe("audio/wav");
  });

  it("holds at most the first minute", async () => {
    const part = await cardPart([heard(0, 1, 30), heard(1, 31, 59.8)], recording(61));
    expect(part?.seconds).toBe(CARD_SECONDS);
  });

  it("answers null for a file with a WAV's size and fields but not its tags", async () => {
    const tagged = async (offset: number, tag: string) => {
      const bytes = new Uint8Array(await recording(2).arrayBuffer());
      bytes.set([...tag].map((letter) => letter.charCodeAt(0)), offset);
      return new Blob([bytes]);
    };
    expect(await cardPart([heard(0, 0, 1)], await tagged(0, "RIFX"))).toBeNull();
    expect(await cardPart([heard(0, 0, 1)], await tagged(8, "AVI "))).toBeNull();
    expect(await cardPart([heard(0, 0, 1)], await tagged(36, "LIST"))).toBeNull();
    expect(await cardPart([heard(0, 0, 1)], await tagged(44, "abcd"))).not.toBeNull();
  });

  it("cuts on a whole sample when the card ends between two samples", async () => {
    // The card ends half a sample after one second.
    const part = await cardPart([heard(0, 0.1, 0.5 + 1 / 32_000)], recording(3));
    const dataBytes = (part?.audio.size ?? 0) - 44;
    expect(dataBytes % 2).toBe(0);
    expect(Math.abs(dataBytes / 2 - (RATE + 0.5))).toBeLessThanOrEqual(0.5);
  });

  it("answers null when nothing fits or the recording is not a WAV", async () => {
    expect(await cardPart([heard(0, 1, 2)], null)).toBeNull();
    expect(await cardPart([heard(0, 5, 12)], recording(4))).toBeNull();
    expect(await cardPart([heard(0, 0, 1)], new Blob([new Uint8Array(100)]))).toBeNull();
    expect(await cardPart([heard(0, 0, 1)], new Blob([new Uint8Array(20)]))).toBeNull();
  });
});
