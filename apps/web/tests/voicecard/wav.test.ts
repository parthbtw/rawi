import { describe, expect, it } from "vitest";
import { WavError, encodeWav, parseWav, wavDurationSeconds } from "@/lib/voicecard/wav";

type Chunk = { id: string; body: Uint8Array; declaredSize?: number };

function chunk(id: string, body: Uint8Array, declaredSize?: number): Chunk {
  return { id, body, declaredSize };
}

// A WAV file put together chunk by chunk, with the pad byte after a chunk of
// odd length.
function riff(chunks: Chunk[]): Uint8Array {
  const parts: number[] = [];
  const pushAscii = (text: string) => {
    for (const char of text) parts.push(char.charCodeAt(0));
  };
  const pushUint32 = (value: number) => {
    parts.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
  };
  pushAscii("RIFF");
  pushUint32(0);
  pushAscii("WAVE");
  for (const { id, body, declaredSize } of chunks) {
    pushAscii(id);
    pushUint32(declaredSize ?? body.length);
    parts.push(...body);
    if (body.length % 2 === 1) parts.push(0);
  }
  return new Uint8Array(parts);
}

function fmt(options: {
  format?: number;
  channels?: number;
  rate?: number;
  bits?: number;
  blockAlign?: number;
  subFormat?: number;
}): Uint8Array {
  const { format = 1, channels = 1, rate = 16000, bits = 16, subFormat } = options;
  const blockAlign = options.blockAlign ?? channels * (bits / 8);
  const size = subFormat === undefined ? 16 : 40;
  const body = new Uint8Array(size);
  const view = new DataView(body.buffer);
  view.setUint16(0, format, true);
  view.setUint16(2, channels, true);
  view.setUint32(4, rate, true);
  view.setUint32(8, rate * blockAlign, true);
  view.setUint16(12, blockAlign, true);
  view.setUint16(14, bits, true);
  if (subFormat !== undefined) {
    view.setUint16(16, 22, true);
    view.setUint16(18, bits, true);
    view.setUint32(20, 0, true);
    // The first two bytes of the sub format GUID name the format.
    view.setUint16(24, subFormat, true);
  }
  return body;
}

function int16Bytes(values: number[]): Uint8Array {
  const body = new Uint8Array(values.length * 2);
  const view = new DataView(body.buffer);
  values.forEach((value, index) => view.setInt16(index * 2, value, true));
  return body;
}

function reasonFor(bytes: Uint8Array): string {
  try {
    parseWav(bytes);
  } catch (error) {
    expect(error).toBeInstanceOf(WavError);
    return (error as Error).message;
  }
  return "parsed";
}

describe("parseWav", () => {
  it("reads what encodeWav writes", () => {
    const samples = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
    const audio = parseWav(encodeWav(samples, 16000));
    expect(audio.sampleRate).toBe(16000);
    expect(audio.channels).toBe(1);
    expect(Array.from(audio.samples)).toEqual(Array.from(samples));
    expect(wavDurationSeconds(audio)).toBeCloseTo(6 / 16000, 12);
  });

  it("skips chunks it does not know, with their pad byte", () => {
    const bytes = riff([
      chunk("JUNK", new Uint8Array(3)),
      chunk("fmt ", fmt({})),
      chunk("LIST", new Uint8Array(5)),
      chunk("data", int16Bytes([5, -5, 7])),
    ]);
    expect(Array.from(parseWav(bytes).samples)).toEqual([5, -5, 7]);
  });

  it("reads the extensible format when it holds PCM", () => {
    const bytes = riff([
      chunk("fmt ", fmt({ format: 0xfffe, subFormat: 1 })),
      chunk("data", int16Bytes([9, 8])),
    ]);
    expect(Array.from(parseWav(bytes).samples)).toEqual([9, 8]);
    const float = riff([
      chunk("fmt ", fmt({ format: 0xfffe, subFormat: 3 })),
      chunk("data", int16Bytes([9, 8])),
    ]);
    expect(reasonFor(float)).toMatch(/PCM/);
  });

  it("mixes stereo down the same way everywhere", () => {
    const bytes = riff([
      chunk("fmt ", fmt({ channels: 2 })),
      chunk("data", int16Bytes([100, 200, -3, 0, 32767, 32767, -32768, -32768, 1, -2])),
    ]);
    const audio = parseWav(bytes);
    expect(audio.channels).toBe(2);
    expect(Array.from(audio.samples)).toEqual([150, -2, 32767, -32768, -1]);
  });

  it("counts the bytes that are there when the data size is unknown", () => {
    for (const declaredSize of [0, 0xffffffff]) {
      const bytes = riff([
        chunk("fmt ", fmt({})),
        chunk("data", int16Bytes([1, 2, 3]), declaredSize),
      ]);
      expect(Array.from(parseWav(bytes).samples)).toEqual([1, 2, 3]);
    }
    // Half a sample at the end is dropped.
    const ragged = riff([chunk("fmt ", fmt({})), chunk("data", new Uint8Array([1, 0, 2]))]);
    expect(Array.from(parseWav(ragged).samples)).toEqual([1]);
  });

  it("refuses files it cannot read, with a reason", () => {
    expect(reasonFor(new Uint8Array(0))).toMatch(/not a WAV/);
    expect(reasonFor(new TextEncoder().encode("RIFF....AVI LIST"))).toMatch(/not a WAV/);
    expect(reasonFor(riff([chunk("data", int16Bytes([1]))]))).toMatch(/before its format/);
    expect(reasonFor(riff([chunk("fmt ", fmt({}))]))).toMatch(/no data/);
    expect(reasonFor(riff([chunk("LIST", new Uint8Array(4))]))).toMatch(/no format/);
    expect(reasonFor(riff([chunk("fmt ", new Uint8Array(8))]))).toMatch(/too short/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ format: 3, bits: 32 })), chunk("data", new Uint8Array(4))]))).toMatch(/PCM/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ bits: 8 })), chunk("data", new Uint8Array(4))]))).toMatch(/16 bit/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ channels: 3 })), chunk("data", new Uint8Array(6))]))).toMatch(/mono or stereo/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ blockAlign: 4 })), chunk("data", new Uint8Array(4))]))).toMatch(/not consistent/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ rate: 96000 })), chunk("data", new Uint8Array(4))]))).toMatch(/sample rate/);
    expect(reasonFor(riff([chunk("fmt ", fmt({ rate: 4000 })), chunk("data", new Uint8Array(4))]))).toMatch(/sample rate/);
  });
});
