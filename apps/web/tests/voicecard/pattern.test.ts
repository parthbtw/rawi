import { describe, expect, it } from "vitest";
import {
  BAND_ROWS,
  COLUMN_COUNT,
  MAX_PEAK_HEIGHT,
  PEAK_MIN_GAP,
  PatternBuilder,
  columnsFromLoudness,
  flatPattern,
  isWovenPattern,
  patternCells,
  patternSvg,
  wovenPattern,
} from "@/lib/voicecard/pattern";
import { encodeWav, floatToInt16, parseWav } from "@/lib/voicecard/wav";

const RATE = 16000;
const FRAME = 320;

// A small seeded random generator, so every run builds the same audio.
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Speech-like test audio: bursts of noise with a rising and falling
// loudness, separated by quiet gaps.
function burstyRecording(
  seed: number,
  bursts: { at: number; seconds: number; level: number }[],
  totalSeconds: number,
): Int16Array {
  const random = seeded(seed);
  const samples = new Int16Array(Math.round(totalSeconds * RATE));
  for (const burst of bursts) {
    const start = Math.round(burst.at * RATE);
    const length = Math.round(burst.seconds * RATE);
    for (let i = 0; i < length && start + i < samples.length; i++) {
      const envelope = Math.sin((Math.PI * i) / length);
      samples[start + i] = Math.round((random() * 2 - 1) * burst.level * envelope);
    }
  }
  return samples;
}

const STORY = [
  { at: 0.6, seconds: 0.9, level: 9000 },
  { at: 1.8, seconds: 0.5, level: 4000 },
  { at: 2.6, seconds: 1.2, level: 12000 },
  { at: 4.2, seconds: 0.7, level: 2500 },
  { at: 5.3, seconds: 1.0, level: 7000 },
];

function padded(samples: Int16Array, framesBefore: number, framesAfter: number): Int16Array {
  const out = new Int16Array(samples.length + (framesBefore + framesAfter) * FRAME);
  out.set(samples, framesBefore * FRAME);
  return out;
}

describe("woven pattern: same recording, same pattern", () => {
  const recording = burstyRecording(7, STORY, 7);

  it("gives the same pattern every time", () => {
    const first = wovenPattern(recording, RATE);
    for (let run = 0; run < 5; run++) {
      expect(wovenPattern(recording, RATE)).toEqual(first);
    }
  });

  it("gives the same pattern from a copy of the samples", () => {
    expect(wovenPattern(Int16Array.from(recording), RATE)).toEqual(
      wovenPattern(recording, RATE),
    );
  });

  it("gives the same pattern after a trip through a WAV file", () => {
    const parsed = parseWav(encodeWav(recording, RATE));
    expect(parsed.sampleRate).toBe(RATE);
    expect(wovenPattern(parsed.samples, parsed.sampleRate)).toEqual(
      wovenPattern(recording, RATE),
    );
  });

  it("gives the same pattern when the audio arrives in pieces of any size", () => {
    const whole = wovenPattern(recording, RATE);
    const random = seeded(99);
    for (let trial = 0; trial < 5; trial++) {
      const builder = new PatternBuilder(RATE);
      let offset = 0;
      while (offset < recording.length) {
        const size = 1 + Math.floor(random() * 6000);
        builder.append(recording.subarray(offset, offset + size));
        offset += size;
      }
      expect(builder.pattern()).toEqual(whole);
    }
  });

  it("gives the same pattern from a stereo file with two equal channels", () => {
    const stereo = encodeStereo(recording, recording);
    const parsed = parseWav(stereo);
    expect(parsed.channels).toBe(2);
    expect(wovenPattern(parsed.samples, RATE)).toEqual(wovenPattern(recording, RATE));
  });

  it("pins the pattern of one fixed recording, so a change to the recipe is seen", () => {
    expect(wovenPattern(recording, RATE).columns).toEqual(GOLDEN_COLUMNS);
  });

  it("changes when the recording changes", () => {
    // The same bursts at the same times, but their loudness swapped round.
    const other = burstyRecording(
      7,
      STORY.map((burst, index) => ({ ...burst, level: STORY[(index + 2) % STORY.length].level })),
      7,
    );
    expect(wovenPattern(other, RATE).columns).not.toEqual(wovenPattern(recording, RATE).columns);
  });
});

describe("woven pattern: the recipe", () => {
  it("is a flat line for silence", () => {
    expect(wovenPattern(new Int16Array(RATE * 3), RATE)).toEqual(flatPattern());
  });

  it("is a flat line for quiet noise under the floor", () => {
    const random = seeded(3);
    const hiss = Int16Array.from({ length: RATE * 2 }, () => Math.round((random() * 2 - 1) * 60));
    expect(wovenPattern(hiss, RATE)).toEqual(flatPattern());
  });

  it("is a flat line for audio shorter than one frame", () => {
    expect(wovenPattern(new Int16Array(100).fill(5000), RATE)).toEqual(flatPattern());
  });

  it("cuts the silence at both ends, however long it is", () => {
    const core = burstyRecording(11, STORY, 7);
    const short = wovenPattern(padded(core, 5, 5), RATE);
    const long = wovenPattern(padded(core, 200, 120), RATE);
    expect(long).toEqual(short);
  });

  it("has 60 whole numbers from 0 to 8 and at least one full height peak", () => {
    const pattern = wovenPattern(burstyRecording(5, STORY, 7), RATE);
    expect(isWovenPattern(pattern)).toBe(true);
    expect(pattern.columns).toHaveLength(COLUMN_COUNT);
    expect(Math.max(...pattern.columns)).toBe(MAX_PEAK_HEIGHT);
  });

  it("puts the tallest diamond where the loudest sound is", () => {
    const samples = burstyRecording(
      21,
      [
        { at: 1.0, seconds: 0.8, level: 3000 },
        { at: 3.0, seconds: 1.0, level: 12000 },
        { at: 5.0, seconds: 0.6, level: 3000 },
      ],
      7,
    );
    const { columns } = wovenPattern(samples, RATE);
    const top = columns.indexOf(MAX_PEAK_HEIGHT);
    // The loud burst is about half way through the trimmed audio.
    expect(top).toBeGreaterThan(25);
    expect(top).toBeLessThan(40);
    // The quiet bursts at both ends still make smaller diamonds.
    expect(columns[3]).toBeGreaterThan(0);
    expect(columns[56]).toBeGreaterThan(0);
    expect(Math.max(...columns.slice(0, 15))).toBeLessThan(MAX_PEAK_HEIGHT);
  });

  it("keeps peaks at least 6 columns apart", () => {
    const loudness = Array.from({ length: COLUMN_COUNT }, (_, i) => (i % 3 === 0 ? 100 : 90));
    const columns = columnsFromLoudness(loudness);
    const peaks = columns
      .map((height, index) => ({ height, index }))
      .filter(({ height, index }) => {
        const left = columns[index - 1] ?? -1;
        const right = columns[index + 1] ?? -1;
        return height > 0 && height > left && height >= right;
      })
      .map(({ index }) => index);
    for (let i = 1; i < peaks.length; i++) {
      expect(peaks[i] - peaks[i - 1]).toBeGreaterThanOrEqual(PEAK_MIN_GAP);
    }
  });

  it("follows the recipe exactly on a hand made loudness row", () => {
    const loudness = new Array<number>(COLUMN_COUNT).fill(0);
    loudness[10] = 100; // the loudest: height 8
    loudness[30] = 50; // about half way: height 5
    loudness[33] = 45; // too close to column 30, so not a peak
    loudness[50] = 10; // under 12 % of the loudest once smoothed: no peak
    const columns = columnsFromLoudness(loudness);
    // Smoothed with weights 1, 2, 1: column 10 is 50, column 30 is 25,
    // column 33 is 22.5 and column 50 is 5. The threshold is 0.12 * 50 = 6.
    // Height of column 30: 2 + round(6 * (25 - 6) / (50 - 6)) = 2 + 3 = 5.
    const expected = new Array<number>(COLUMN_COUNT).fill(0);
    for (let i = 0; i < COLUMN_COUNT; i++) {
      expected[i] = Math.max(0, 8 - Math.abs(i - 10), 5 - Math.abs(i - 30));
    }
    expect(columns).toEqual(expected);
  });

  it("refuses a sample rate it cannot use", () => {
    expect(() => new PatternBuilder(0)).toThrow(RangeError);
  });
});

describe("woven pattern: drawing", () => {
  it("draws a diamond of height h with 2h^2 - 2h + 1 cells in nested rings", () => {
    const columns = new Array<number>(COLUMN_COUNT).fill(0);
    for (let i = 0; i < COLUMN_COUNT; i++) columns[i] = Math.max(0, 8 - Math.abs(i - 20));
    const cells = patternCells({ version: 1, columns });
    expect(cells).toHaveLength(2 * 64 - 16 + 1);
    const centre = cells.find((cell) => cell.column === 20 && cell.row === 0);
    expect(centre?.ring).toBe(7);
    const tip = cells.find((cell) => cell.column === 13);
    expect(tip).toEqual({ column: 13, row: 0, ring: 0 });
    expect(Math.max(...cells.map((cell) => Math.abs(cell.row)))).toBe((BAND_ROWS - 1) / 2);
  });

  it("draws the same SVG for the same pattern, with a title for screen readers", () => {
    const pattern = wovenPattern(burstyRecording(7, STORY, 7), RATE);
    const svg = patternSvg(pattern, { title: "Woven pattern of this recording" });
    expect(patternSvg(pattern, { title: "Woven pattern of this recording" })).toBe(svg);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('role="img"');
    expect(svg).toContain("<title>Woven pattern of this recording</title>");
    expect(svg).not.toContain("NaN");
  });

  it("draws only the thread and the dashes for silence", () => {
    const svg = patternSvg(flatPattern());
    const rects = svg.match(/<rect /g) ?? [];
    // Background, thread and 30 dashes on each border.
    expect(rects).toHaveLength(1 + 1 + 60);
    expect(svg).toContain('aria-hidden="true"');
  });

  it("escapes a title", () => {
    expect(patternSvg(flatPattern(), { title: 'a <b> & "c"' })).toContain(
      "<title>a &lt;b&gt; &amp; &quot;c&quot;</title>",
    );
  });
});

describe("isWovenPattern", () => {
  it("accepts a pattern and refuses anything else", () => {
    expect(isWovenPattern(flatPattern())).toBe(true);
    expect(isWovenPattern({ version: 2, columns: flatPattern().columns })).toBe(false);
    expect(isWovenPattern({ version: 1, columns: [1, 2, 3] })).toBe(false);
    expect(isWovenPattern({ version: 1, columns: new Array(60).fill(9) })).toBe(false);
    expect(isWovenPattern({ version: 1, columns: new Array(60).fill(1.5) })).toBe(false);
    expect(isWovenPattern(null)).toBe(false);
  });
});

describe("floatToInt16", () => {
  it("clips, scales and rounds the same way every time", () => {
    const input = Float32Array.from([0, 1, -1, 2, -2, 0.5, -0.5, Number.NaN]);
    expect(Array.from(floatToInt16(input))).toEqual([
      0, 32767, -32767, 32767, -32767, 16384, -16383, 0,
    ]);
  });
});

function encodeStereo(left: Int16Array, right: Int16Array): Uint8Array {
  const frames = left.length;
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + frames * 4, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, frames * 4, true);
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 4, left[i], true);
    view.setInt16(46 + i * 4, right[i], true);
  }
  return bytes;
}

// The recipe's answer for recording seed 7: five diamonds for five bursts,
// 6, 3, 8, 3 and 5 high for levels 9000, 4000, 12000, 2500 and 7000. If
// this changes, the recipe changed: bump PATTERN_VERSION and say why.
// prettier-ignore
const GOLDEN_COLUMNS: number[] = [2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0, 0, 0, 1, 2, 3, 2, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 1, 2, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 4, 3, 2, 1];
