// The woven pattern of a Voice card, made from its recording. It is
// inspired by Al Sadu weaving. It is not Sadu, and the app never calls it
// that.
//
// The recipe is Parth's (brief of 14 December 2026, Part 6 step 4). This
// file fixes the numbers the recipe leaves open:
//
// 1. Cut the silence at both ends. The audio is cut into frames of 20 ms.
//    The loudness of a frame is the root mean square (RMS) of its samples,
//    averaged with the two frames on each side so a click is not mistaken
//    for speech. A frame is sound when that loudness is at least a tenth of
//    the loudest frame and at least 164 (about -46 dB below full scale).
//    Everything before the first sound frame and after the last one is cut.
// 2. Split the rest into 60 equal columns. Samples left over at the end
//    (fewer than 60) are dropped.
// 3. The loudness of a column is the RMS of its samples, smoothed with its
//    neighbours: the column counts twice and the column on each side once
//    (at an edge, the column twice and its one neighbour once).
// 4. Peaks are chosen loudest first. A column becomes a peak when it is
//    louder than 12 % of the loudest column and at least 6 columns away
//    from every peak chosen before it. Equal loudness goes to the column
//    further left.
// 5. A peak's height runs from 2 (at 12 % of the loudest) to 8 (the
//    loudest), in proportion to its loudness, rounded to a whole number.
// 6. Each column is as high as the tallest (peak height minus distance to
//    that peak), and never below 0. That makes diamonds.
// 7. Drawing (patternCells, patternSvg): each column is mirrored up and
//    down around a centre thread, the cells form nested rings that change
//    colour, and a border of small dashes runs above and below.
//
// Same recording, same pattern: the steps use only +, -, *, /, Math.sqrt,
// Math.round and comparisons, which JavaScript defines exactly (IEEE 754
// double precision), so every browser and server gets the same numbers.
// Silence gives a flat line: every column is 0.

export const PATTERN_VERSION = 1;
export const COLUMN_COUNT = 60;
export const FRAME_SECONDS = 0.02;
export const TRIM_SMOOTHING_RADIUS = 2;
export const SILENCE_RELATIVE = 0.1;
export const SILENCE_FLOOR = 164;
export const PEAK_MIN_GAP = 6;
export const PEAK_MIN_FRACTION = 0.12;
export const MIN_PEAK_HEIGHT = 2;
export const MAX_PEAK_HEIGHT = 8;

// Sums of squared 16 bit samples stay exact in a double up to this many
// samples (2^53 / 2^30), which is over 170 seconds at 48 kHz.
export const MAX_SAMPLES = 8_000_000;

export type WovenPattern = {
  version: typeof PATTERN_VERSION;
  // One whole number from 0 to 8 for each of the 60 columns.
  columns: number[];
};

export function flatPattern(): WovenPattern {
  return { version: PATTERN_VERSION, columns: new Array<number>(COLUMN_COUNT).fill(0) };
}

export function isWovenPattern(value: unknown): value is WovenPattern {
  if (typeof value !== "object" || value === null) return false;
  const { version, columns } = value as { version?: unknown; columns?: unknown };
  return (
    version === PATTERN_VERSION &&
    Array.isArray(columns) &&
    columns.length === COLUMN_COUNT &&
    columns.every(
      (height) =>
        typeof height === "number" &&
        Number.isInteger(height) &&
        height >= 0 &&
        height <= MAX_PEAK_HEIGHT,
    )
  );
}

// Steps 3 to 6, from the RMS loudness of each column.
export function columnsFromLoudness(loudness: readonly number[]): number[] {
  const count = loudness.length;
  const smoothed = loudness.map((value, index) => {
    let sum = 2 * value;
    let weight = 2;
    if (index > 0) {
      sum += loudness[index - 1];
      weight += 1;
    }
    if (index < count - 1) {
      sum += loudness[index + 1];
      weight += 1;
    }
    return sum / weight;
  });

  let loudest = 0;
  for (const value of smoothed) if (value > loudest) loudest = value;
  if (!(loudest > 0)) return new Array<number>(count).fill(0);

  const threshold = PEAK_MIN_FRACTION * loudest;
  const order = smoothed
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index);

  const peaks: { index: number; height: number }[] = [];
  for (const { value, index } of order) {
    if (!(value > threshold)) break;
    if (peaks.some((peak) => Math.abs(peak.index - index) < PEAK_MIN_GAP)) continue;
    const share = (value - threshold) / (loudest - threshold);
    const height =
      MIN_PEAK_HEIGHT + Math.round((MAX_PEAK_HEIGHT - MIN_PEAK_HEIGHT) * share);
    peaks.push({ index, height: Math.min(MAX_PEAK_HEIGHT, Math.max(MIN_PEAK_HEIGHT, height)) });
  }

  return smoothed.map((_, index) => {
    let height = 0;
    for (const peak of peaks) {
      const reach = peak.height - Math.abs(peak.index - index);
      if (reach > height) height = reach;
    }
    return height;
  });
}

// Builds the pattern as audio arrives, so the card recorder can weave it
// while the person speaks. pattern() after the last append gives exactly
// what wovenPattern gives for the whole recording.
export class PatternBuilder {
  private prefix: Float64Array;
  private length = 0;

  constructor(private readonly sampleRate: number) {
    if (!(sampleRate >= 1000 && sampleRate <= 192000)) {
      throw new RangeError("The sample rate must be between 1000 and 192000.");
    }
    this.prefix = new Float64Array(1 + Math.round(sampleRate));
  }

  get samples(): number {
    return this.length;
  }

  append(chunk: Int16Array): this {
    if (this.length + chunk.length > MAX_SAMPLES) {
      throw new RangeError("The recording is too long for a woven pattern.");
    }
    if (this.length + chunk.length + 1 > this.prefix.length) {
      let size = this.prefix.length;
      while (this.length + chunk.length + 1 > size) size *= 2;
      const grown = new Float64Array(size);
      grown.set(this.prefix.subarray(0, this.length + 1));
      this.prefix = grown;
    }
    let sum = this.prefix[this.length];
    for (let i = 0; i < chunk.length; i++) {
      const sample = chunk[i];
      sum += sample * sample;
      this.prefix[this.length + i + 1] = sum;
    }
    this.length += chunk.length;
    return this;
  }

  // The part of the recording that is left once the silence at both ends
  // is cut, as sample positions [start, end). Null when it is all silence.
  soundRange(): { start: number; end: number } | null {
    const frame = Math.max(1, Math.round(this.sampleRate * FRAME_SECONDS));
    const frameCount = Math.floor(this.length / frame);
    if (frameCount === 0) return null;

    const rms = new Float64Array(frameCount);
    for (let f = 0; f < frameCount; f++) {
      const energy = this.prefix[(f + 1) * frame] - this.prefix[f * frame];
      rms[f] = Math.sqrt(energy / frame);
    }
    const smooth = new Float64Array(frameCount);
    let loudest = 0;
    for (let f = 0; f < frameCount; f++) {
      let sum = 0;
      let used = 0;
      const from = Math.max(0, f - TRIM_SMOOTHING_RADIUS);
      const to = Math.min(frameCount - 1, f + TRIM_SMOOTHING_RADIUS);
      for (let other = from; other <= to; other++) {
        sum += rms[other];
        used += 1;
      }
      smooth[f] = sum / used;
      if (smooth[f] > loudest) loudest = smooth[f];
    }
    const threshold = Math.max(SILENCE_FLOOR, SILENCE_RELATIVE * loudest);
    let first = -1;
    let last = -1;
    for (let f = 0; f < frameCount; f++) {
      if (smooth[f] >= threshold) {
        if (first < 0) first = f;
        last = f;
      }
    }
    if (first < 0) return null;
    return { start: first * frame, end: (last + 1) * frame };
  }

  // Steps 2 and 3 before smoothing: the RMS loudness of each of the 60
  // columns. Null when there is no sound, or less than one sample a column.
  columnLoudness(): number[] | null {
    const range = this.soundRange();
    if (range === null) return null;
    const width = Math.floor((range.end - range.start) / COLUMN_COUNT);
    if (width < 1) return null;
    const loudness: number[] = [];
    for (let column = 0; column < COLUMN_COUNT; column++) {
      const from = range.start + column * width;
      const energy = this.prefix[from + width] - this.prefix[from];
      loudness.push(Math.sqrt(energy / width));
    }
    return loudness;
  }

  pattern(): WovenPattern {
    const loudness = this.columnLoudness();
    if (loudness === null) return flatPattern();
    return { version: PATTERN_VERSION, columns: columnsFromLoudness(loudness) };
  }
}

export function wovenPattern(samples: Int16Array, sampleRate: number): WovenPattern {
  return new PatternBuilder(sampleRate).append(samples).pattern();
}

// ---- Drawing ------------------------------------------------------------

// Rows of the band: 8 above the centre row, the centre row, 8 below.
export const BAND_ROWS = 2 * MAX_PEAK_HEIGHT - 1;

export type PatternCell = {
  column: number;
  // From -(MAX_PEAK_HEIGHT - 1) above the centre to MAX_PEAK_HEIGHT - 1 below.
  row: number;
  // 0 is the outer ring of a diamond, counting up towards its centre.
  ring: number;
};

// The filled cells of the band. A column of height h fills the 2h - 1 cells
// around the centre row, so a peak of height h is a diamond 2h - 1 cells
// wide and tall, and the ring of a cell is its distance from the edge of
// its column.
export function patternCells(pattern: WovenPattern): PatternCell[] {
  const cells: PatternCell[] = [];
  pattern.columns.forEach((height, column) => {
    for (let row = 1 - height; row <= height - 1; row++) {
      cells.push({ column, row, ring: height - 1 - Math.abs(row) });
    }
  });
  return cells;
}

export type PatternColours = {
  // Ring colours from the outside in. They repeat for deeper rings.
  rings: string[];
  thread: string;
  dashes: string;
  background: string | null;
};

// The blues, navy, black and white of the design, by their token names in
// app/design-tokens.css: the background is --color-blue-900 (navy). The
// rings, from the outside in, are --color-white, --color-blue-800,
// --color-blue-200, --color-black, --color-blue-300 and --color-blue-700.
// No ring has the background's colour, and rings that touch always differ
// in lightness, also where the colours repeat in a tall diamond.
export const DEFAULT_PATTERN_COLOURS: PatternColours = {
  rings: ["#FFFFFF", "#014687", "#A3CFE6", "#000000", "#7EB4D4", "#1D68A2"],
  thread: "#FFFFFF",
  dashes: "#A3CFE6",
  background: "#010038",
};

export type PatternSvgOptions = {
  colours?: PatternColours;
  // Size of one cell in SVG units.
  cell?: number;
  title?: string;
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNumber(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

// The pattern as a standalone SVG image: a dashed border row, a gap, the
// band of 15 rows around its thread, a gap and the second dashed row.
// Cells of one colour that touch along a row are drawn as one rectangle.
export function patternSvg(pattern: WovenPattern, options: PatternSvgOptions = {}): string {
  const colours = options.colours ?? DEFAULT_PATTERN_COLOURS;
  const cell = options.cell ?? 4;
  const width = COLUMN_COUNT * cell;
  const bandTop = 2 * cell;
  const height = bandTop + BAND_ROWS * cell + 2 * cell;
  const centreY = bandTop + (MAX_PEAK_HEIGHT - 1) * cell;
  const parts: string[] = [];

  if (colours.background !== null) {
    parts.push(
      `<rect width="${width}" height="${height}" fill="${escapeXml(colours.background)}"/>`,
    );
  }
  // The thread runs through the middle of the centre row.
  parts.push(
    `<rect x="0" y="${formatNumber(centreY + cell / 3)}" width="${width}" height="${formatNumber(cell / 3)}" fill="${escapeXml(colours.thread)}"/>`,
  );

  const byRow = new Map<number, PatternCell[]>();
  for (const c of patternCells(pattern)) {
    const list = byRow.get(c.row) ?? [];
    list.push(c);
    byRow.set(c.row, list);
  }
  for (const row of [...byRow.keys()].sort((a, b) => a - b)) {
    const cells = (byRow.get(row) ?? []).sort((a, b) => a.column - b.column);
    let runStart = 0;
    for (let i = 1; i <= cells.length; i++) {
      const previous = cells[i - 1];
      const current = cells[i];
      const continues =
        current !== undefined &&
        current.column === previous.column + 1 &&
        current.ring % colours.rings.length === previous.ring % colours.rings.length;
      if (continues) continue;
      const first = cells[runStart];
      const fill = colours.rings[first.ring % colours.rings.length];
      parts.push(
        `<rect x="${first.column * cell}" y="${centreY + row * cell}" width="${(previous.column - first.column + 1) * cell}" height="${cell}" fill="${escapeXml(fill)}"/>`,
      );
      runStart = i;
    }
  }

  // Small dashes: one cell long and half a cell high, one cell apart.
  for (const y of [cell / 2, height - cell]) {
    for (let column = 0; column < COLUMN_COUNT; column += 2) {
      parts.push(
        `<rect x="${column * cell + cell / 2}" y="${formatNumber(y)}" width="${cell}" height="${formatNumber(cell / 2)}" fill="${escapeXml(colours.dashes)}"/>`,
      );
    }
  }

  const title = options.title ? `<title>${escapeXml(options.title)}</title>` : "";
  const label = options.title ? ` role="img" aria-label="${escapeXml(options.title)}"` : ` aria-hidden="true"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${label}>${title}${parts.join("")}</svg>`;
}
