import { describe, expect, it } from "vitest";
import {
  BAND_ROWS,
  COLUMN_COUNT,
  DEFAULT_PATTERN_COLOURS,
  MAX_PEAK_HEIGHT,
  MAX_SAMPLES,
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

// A square wave in steps: every sample is +level or -level, so the RMS
// loudness of any stretch of one step is exactly its level. Each step is a
// number of 20 ms frames.
function steps(parts: [frames: number, level: number][]): Int16Array {
  const total = parts.reduce((sum, [frames]) => sum + frames * FRAME, 0);
  const samples = new Int16Array(total);
  let at = 0;
  for (const [frames, level] of parts) {
    for (let i = 0; i < frames * FRAME; i++) samples[at + i] = i % 2 === 0 ? level : -level;
    at += frames * FRAME;
  }
  return samples;
}

// Step 6 of the recipe: each column is as high as the tallest peak minus
// its distance to that peak. Peaks are [column, height].
function diamonds(peaks: [number, number][]): number[] {
  return Array.from({ length: COLUMN_COUNT }, (_, column) =>
    Math.max(0, ...peaks.map(([at, height]) => height - Math.abs(column - at))),
  );
}

function loudnessRow(values: Record<number, number>): number[] {
  const row = new Array<number>(COLUMN_COUNT).fill(0);
  for (const [column, value] of Object.entries(values)) row[Number(column)] = value;
  return row;
}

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

  it("keeps every sample when the audio arrives in pieces", () => {
    const whole = new PatternBuilder(RATE).append(recording);
    for (const size of [1, 2, 3, 7, 319, 320, 321, 4096, 16001]) {
      const builder = new PatternBuilder(RATE);
      for (let offset = 0; offset < recording.length; offset += size) {
        builder.append(recording.subarray(offset, offset + size));
      }
      expect(builder.samples, `pieces of ${size}`).toBe(recording.length);
      expect(builder.soundRange(), `pieces of ${size}`).toEqual(whole.soundRange());
      expect(builder.columnLoudness(), `pieces of ${size}`).toEqual(whole.columnLoudness());
      expect(builder.pattern(), `pieces of ${size}`).toEqual(whole.pattern());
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
    expect(() => new PatternBuilder(999)).toThrow(RangeError);
    expect(() => new PatternBuilder(192001)).toThrow(RangeError);
  });

  it("refuses audio longer than it can add up exactly", () => {
    expect(() => new PatternBuilder(RATE).append(new Int16Array(MAX_SAMPLES + 1))).toThrow(
      RangeError,
    );
    const builder = new PatternBuilder(RATE).append(new Int16Array(10));
    expect(() => builder.append(new Int16Array(MAX_SAMPLES - 9))).toThrow(RangeError);
    expect(builder.samples).toBe(10);
  });
});

describe("woven pattern: the recipe's numbers", () => {
  it("cuts the silence where the smoothed loudness falls under a tenth of the loudest", () => {
    // 10 silent frames, 50 at 10000, 50 at exactly a tenth of that, 10 silent.
    const samples = steps([
      [10, 0],
      [50, 10000],
      [50, 1000],
      [10, 0],
    ]);
    // Each frame's loudness is averaged with 2 frames on each side, and a
    // frame is sound at 1000 or more. Frame 8 averages one loud frame:
    // 10000 / 5 = 2000. Frame 107 is 1000. Frame 108 has a silent frame in
    // its window: 4 * 1000 / 5 = 800.
    expect(new PatternBuilder(RATE).append(samples).soundRange()).toEqual({
      start: 8 * FRAME,
      end: 108 * FRAME,
    });
  });

  it("never counts sound under the floor of 164 as speech, even in a quiet recording", () => {
    // The loudest is 1000, so a tenth is 100 and the floor decides.
    const under = steps([
      [10, 0],
      [50, 1000],
      [50, 150],
      [10, 0],
    ]);
    // Frame 61 averages 1000 + 4 * 150 = 320; frame 62 is 150.
    expect(new PatternBuilder(RATE).append(under).soundRange()).toEqual({
      start: 8 * FRAME,
      end: 62 * FRAME,
    });
    const over = steps([
      [10, 0],
      [50, 1000],
      [50, 200],
      [10, 0],
    ]);
    // Frame 107 is 200; frame 108 averages 4 * 200 / 5 = 160.
    expect(new PatternBuilder(RATE).append(over).soundRange()).toEqual({
      start: 8 * FRAME,
      end: 108 * FRAME,
    });
  });

  it("measures the loudness of each of the 60 columns exactly", () => {
    // One frame (320 samples) a column, each louder than the last.
    const levels = Array.from({ length: COLUMN_COUNT }, (_, column) => 1000 + 100 * column);
    const builder = new PatternBuilder(RATE).append(steps(levels.map((level) => [1, level])));
    expect(builder.soundRange()).toEqual({ start: 0, end: COLUMN_COUNT * FRAME });
    expect(builder.columnLoudness()).toEqual(levels);
    expect(new PatternBuilder(RATE).append(new Int16Array(RATE)).columnLoudness()).toBeNull();
  });

  it("keeps two peaks exactly 6 columns apart, and only the louder of two 5 apart", () => {
    // Smoothed with weights 1, 2, 1: column 10 is 50 and column 16 is 40.
    // The threshold is 0.12 * 50 = 6, so column 16 is
    // 2 + round(6 * (40 - 6) / (50 - 6)) = 7 high.
    expect(columnsFromLoudness(loudnessRow({ 10: 100, 16: 80 }))).toEqual(
      diamonds([
        [10, 8],
        [16, 7],
      ]),
    );
    // Column 15 is too close to column 10. Its right shoulder, column 16
    // (smoothed 20), is 6 away: 2 + round(6 * (20 - 6) / 44) = 4 high.
    expect(columnsFromLoudness(loudnessRow({ 10: 100, 15: 80 }))).toEqual(
      diamonds([
        [10, 8],
        [16, 4],
      ]),
    );
  });

  it("makes a peak of a column above 12 % of the loudest, and none at 12 % or 11 %", () => {
    // Two blocks of 5 columns. Smoothed, the middle of a block keeps its
    // value, so the loudest is 100 and the threshold is 0.12 * 100 = 12.
    const blocks = (quiet: number) => {
      const row: Record<number, number> = {};
      for (let column = 5; column <= 9; column++) row[column] = 100;
      for (let column = 30; column <= 34; column++) row[column] = quiet;
      return loudnessRow(row);
    };
    // Equal loudness goes to the column further left: 6 and 31.
    expect(columnsFromLoudness(blocks(12.5))).toEqual(
      diamonds([
        [6, 8],
        [31, 2],
      ]),
    );
    expect(columnsFromLoudness(blocks(12))).toEqual(diamonds([[6, 8]]));
    expect(columnsFromLoudness(blocks(11))).toEqual(diamonds([[6, 8]]));
    // Height grows with loudness: 2 + round(6 * (56 - 12) / (100 - 12)) = 5.
    expect(columnsFromLoudness(blocks(56))).toEqual(
      diamonds([
        [6, 8],
        [31, 5],
      ]),
    );
  });

  it("smooths each column with its neighbours before it chooses peaks", () => {
    // Alone, column 20 is the loudest. Smoothed, it is 50 while the middle
    // of the three columns at 60 stays 60, so the wide sound is the tallest.
    // Column 20: 2 + round(6 * (50 - 7.2) / (60 - 7.2)) = 7.
    expect(columnsFromLoudness(loudnessRow({ 20: 100, 40: 60, 41: 60, 42: 60 }))).toEqual(
      diamonds([
        [41, 8],
        [20, 7],
      ]),
    );
  });

  it("smooths the first and last columns with the one neighbour they have", () => {
    // Column 1: (2 * 100 + 20 + 0) / 4 = 55. Column 0: (2 * 20 + 100) / 3.
    // Both ends: 2 + round(6 * (55 - 12) / (100 - 12)) = 5.
    expect(columnsFromLoudness(loudnessRow({ 0: 20, 1: 100, 30: 200, 58: 100, 59: 20 }))).toEqual(
      diamonds([
        [30, 8],
        [1, 5],
        [58, 5],
      ]),
    );
  });

  it("gives equal loudness to the column further left", () => {
    expect(columnsFromLoudness(loudnessRow({ 10: 100, 13: 100 }))).toEqual(diamonds([[10, 8]]));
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

  it("paints every cell of the band in its ring's colour, and nothing else", () => {
    const pattern = wovenPattern(burstyRecording(7, STORY, 7), RATE);
    const svg = patternSvg(pattern);
    // 60 columns of 4 units; 2 rows for the top dashes, 15 band rows and 2
    // rows for the bottom dashes.
    expect(svg).toContain('viewBox="0 0 240 76"');
    const cell = 4;
    const centreY = 2 * cell + (MAX_PEAK_HEIGHT - 1) * cell;
    const painted = new Map<string, string>();
    for (const rect of rectsOf(svg)) {
      if (rect.height !== cell) continue;
      const row = (rect.y - centreY) / cell;
      for (let x = rect.x; x < rect.x + rect.width; x += cell) {
        const key = `${x / cell},${row}`;
        expect(painted.has(key), key).toBe(false);
        painted.set(key, rect.fill);
      }
    }
    const { rings } = DEFAULT_PATTERN_COLOURS;
    const expected = new Map(
      patternCells(pattern).map((c) => [`${c.column},${c.row}`, rings[c.ring % rings.length]]),
    );
    expect(painted).toEqual(expected);
    // The tallest diamond reaches the deepest ring, so the colours wrap.
    expect(Math.max(...patternCells(pattern).map((c) => c.ring))).toBe(MAX_PEAK_HEIGHT - 1);
  });

  it("draws the thread through the middle and a border of small dashes above and below", () => {
    const rects = rectsOf(patternSvg(flatPattern()));
    // The background is the full size; the thread is a third of a row high.
    const thread = rects.filter((rect) => rect.width === 240 && rect.height < 4);
    expect(thread).toHaveLength(1);
    expect(thread[0].y).toBeCloseTo(36 + 4 / 3, 3);
    expect(thread[0].height).toBeCloseTo(4 / 3, 3);
    const dashes = rects.filter((rect) => rect.height === 2);
    expect(dashes.map((rect) => rect.y)).toEqual([
      ...new Array<number>(30).fill(2),
      ...new Array<number>(30).fill(72),
    ]);
    expect(dashes.slice(0, 30).map((rect) => rect.x)).toEqual(
      Array.from({ length: 30 }, (_, i) => i * 8 + 2),
    );
    expect(dashes.every((rect) => rect.width === 4)).toBe(true);
  });

  it("uses ring colours that stand out from the background and from each other", () => {
    const { rings, background } = DEFAULT_PATTERN_COLOURS;
    expect(rings).not.toContain(background);
    expect(contrast(rings[0], background as string)).toBeGreaterThan(3);
    for (let i = 0; i < rings.length; i++) {
      const next = rings[(i + 1) % rings.length];
      expect(contrast(rings[i], next), `${rings[i]} next to ${next}`).toBeGreaterThan(2.5);
    }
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
    expect(isWovenPattern({ version: 1, columns: [-1, ...new Array(59).fill(0)] })).toBe(false);
    expect(isWovenPattern({ version: 1, columns: ["1", ...new Array(59).fill(0)] })).toBe(false);
    expect(isWovenPattern({ version: 1, columns: new Array(61).fill(0) })).toBe(false);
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

type Rect = { x: number; y: number; width: number; height: number; fill: string };

// The rectangles of an SVG the pattern drew, with their numbers read back.
function rectsOf(svg: string): Rect[] {
  return [...svg.matchAll(/<rect ([^>]*)\/>/g)].map((match) => {
    const attributes = Object.fromEntries(
      [...match[1].matchAll(/([a-z]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
    );
    return {
      x: Number(attributes.x ?? 0),
      y: Number(attributes.y ?? 0),
      width: Number(attributes.width),
      height: Number(attributes.height),
      fill: attributes.fill,
    };
  });
}

// The WCAG contrast ratio of two colours written #RRGGBB.
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const value = parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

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
