import { describe, expect, it } from "vitest";
import { encodeWav, toInt16, wavBlob, WAV_HEADER_BYTES } from "@/lib/live/wav";
import { decodeWav } from "../../e2e/wav";

describe("wav", () => {
  it("writes a 16 kHz mono 16 bit WAV that reads back sample for sample", () => {
    const samples = new Int16Array([0, 1, -1, 32767, -32768, 1234, -4321]);
    const file = Buffer.from(encodeWav(samples, 16_000));
    expect(file.length).toBe(WAV_HEADER_BYTES + samples.length * 2);
    const read = decodeWav(file);
    expect(read.sampleRate).toBe(16_000);
    expect(read.channels).toBe(1);
    expect(Array.from(read.samples)).toEqual(Array.from(samples));
  });

  it("turns float samples into 16 bit ones and clips what is out of range", () => {
    expect(Array.from(toInt16(new Float32Array([0, 0.5, -0.5, 1, -1, 2, -2])))).toEqual([
      0, 16384, -16384, 32767, -32768, 32767, -32768,
    ]);
  });

  it("types the blob as audio/wav", async () => {
    const blob = wavBlob(new Float32Array(160), 16_000);
    expect(blob.type).toBe("audio/wav");
    expect(blob.size).toBe(WAV_HEADER_BYTES + 320);
    const read = decodeWav(Buffer.from(await blob.arrayBuffer()));
    expect(read.samples.length).toBe(160);
  });
});
