// QR codes for the back of a Voice card and the A4 print page.
//
// Adapted from Project Nayuki's QR Code generator library, cut down to
// byte mode (any text, as UTF-8) in versions 1 to 10, which holds up to
// 213 bytes at level M. A card's address is about 75 bytes. It follows the
// QR code standard (ISO/IEC 18004): Reed-Solomon error correction over
// GF(256), the standard block tables, finder, timing and alignment
// patterns, format and version information, and the eight masks scored
// with the standard's four penalty rules. Its codes are module for module
// the codes of the original library, and a real QR reader read them back
// (docs/research.md). The library's notice follows, as its licence asks.
//
// QR Code generator library
//
// Copyright (c) Project Nayuki. (MIT License)
// https://www.nayuki.io/page/qr-code-generator-library
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions:
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
// - The Software is provided "as is", without warranty of any kind, express or
//   implied, including but not limited to the warranties of merchantability,
//   fitness for a particular purpose and noninfringement. In no event shall the
//   authors or copyright holders be liable for any claim, damages or other
//   liability, whether in an action of contract, tort or otherwise, arising from,
//   out of or in connection with the Software or the use or other dealings in the
//   Software.

export type QrLevel = "L" | "M" | "Q" | "H";

export type QrCode = {
  version: number;
  size: number;
  level: QrLevel;
  mask: number;
  // Row by row, true for a dark module.
  modules: boolean[][];
};

export const MAX_QR_VERSION = 10;

// Two bits of the format information for each level.
const FORMAT_BITS: Record<QrLevel, number> = { L: 1, M: 0, Q: 3, H: 2 };
const LEVEL_INDEX: Record<QrLevel, number> = { L: 0, M: 1, Q: 2, H: 3 };

// Error correction codewords per block and the number of blocks, for
// versions 1 to 10, by level L, M, Q, H (the standard's table 9).
const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
];
const BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
];

// Modules left for data and error correction once the fixed patterns are
// drawn.
function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignments = Math.floor(version / 7) + 2;
    result -= (25 * alignments - 10) * alignments - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function dataCodewords(version: number, level: QrLevel): number {
  const index = LEVEL_INDEX[level];
  return (
    Math.floor(rawDataModules(version) / 8) -
    ECC_PER_BLOCK[index][version - 1] * BLOCKS[index][version - 1]
  );
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let position = size - 7; result.length < count; position -= step) {
    result.splice(1, 0, position);
  }
  return result;
}

// Multiplication in GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coefficient, i) => {
      result[i] ^= gfMultiply(coefficient, factor);
    });
  }
  return result;
}

function utf8(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

// The data codewords: byte mode, the length, the bytes, a terminator and
// the standard's pad bytes.
function encodeData(bytes: number[], version: number, level: QrLevel): number[] | null {
  const countBits = version <= 9 ? 8 : 16;
  const capacity = dataCodewords(version, level) * 8;
  if (4 + countBits + bytes.length * 8 > capacity) return null;
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    codewords.push(bits.slice(i, i + 8).reduce((value, bit) => (value << 1) | bit, 0));
  }
  for (let pad = 0xec; codewords.length < capacity / 8; pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

// Splits the data into blocks, adds error correction to each and
// interleaves them.
function withErrorCorrection(data: number[], version: number, level: QrLevel): number[] {
  const index = LEVEL_INDEX[level];
  const blockCount = BLOCKS[index][version - 1];
  const eccLength = ECC_PER_BLOCK[index][version - 1];
  const raw = Math.floor(rawDataModules(version) / 8);
  const shortBlocks = blockCount - (raw % blockCount);
  const shortLength = Math.floor(raw / blockCount);
  const divisor = rsDivisor(eccLength);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < blockCount; i++) {
    const block = data.slice(k, k + shortLength - eccLength + (i < shortBlocks ? 0 : 1));
    k += block.length;
    const ecc = rsRemainder(block, divisor);
    if (i < shortBlocks) block.push(0);
    blocks.push(block.concat(ecc));
  }
  const result: number[] = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortLength - eccLength || j >= shortBlocks) result.push(block[i]);
    });
  }
  return result;
}

class Matrix {
  readonly modules: boolean[][];
  readonly fixed: boolean[][];

  constructor(readonly size: number) {
    this.modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  setFixed(x: number, y: number, dark: boolean): void {
    this.modules[y][x] = dark;
    this.fixed[y][x] = true;
  }
}

function drawFinder(matrix: Matrix, x: number, y: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= matrix.size || yy >= matrix.size) continue;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      matrix.setFixed(xx, yy, distance !== 2 && distance !== 4);
    }
  }
}

function drawAlignment(matrix: Matrix, x: number, y: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      matrix.setFixed(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
}

// The 15 bits of format information: the level and the mask, with their
// BCH code, masked with 101010000010010.
export function formatBits(level: QrLevel, mask: number): number {
  const data = (FORMAT_BITS[level] << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  return ((data << 10) | remainder) ^ 0x5412;
}

function drawFormat(matrix: Matrix, level: QrLevel, mask: number): void {
  const bits = formatBits(level, mask);
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;
  const size = matrix.size;
  for (let i = 0; i <= 5; i++) matrix.setFixed(8, i, bit(i));
  matrix.setFixed(8, 7, bit(6));
  matrix.setFixed(8, 8, bit(7));
  matrix.setFixed(7, 8, bit(8));
  for (let i = 9; i < 15; i++) matrix.setFixed(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) matrix.setFixed(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) matrix.setFixed(8, size - 15 + i, bit(i));
  // The dark module.
  matrix.setFixed(8, size - 8, true);
}

// The 18 bits of version information, drawn from version 7 on.
export function versionBits(version: number): number {
  let remainder = version;
  for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  return (version << 12) | remainder;
}

function drawVersion(matrix: Matrix, version: number): void {
  if (version < 7) return;
  const bits = versionBits(version);
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) !== 0;
    const a = matrix.size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    matrix.setFixed(a, b, dark);
    matrix.setFixed(b, a, dark);
  }
}

function drawFixedPatterns(matrix: Matrix, version: number, level: QrLevel): void {
  const size = matrix.size;
  for (let i = 0; i < size; i++) {
    matrix.setFixed(6, i, i % 2 === 0);
    matrix.setFixed(i, 6, i % 2 === 0);
  }
  drawFinder(matrix, 3, 3);
  drawFinder(matrix, size - 4, 3);
  drawFinder(matrix, 3, size - 4);
  const positions = alignmentPositions(version);
  const last = positions.length - 1;
  positions.forEach((y, i) => {
    positions.forEach((x, j) => {
      const nearFinder = (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
      if (!nearFinder) drawAlignment(matrix, x, y);
    });
  });
  // Reserves the format areas; the real bits are drawn with the mask.
  drawFormat(matrix, level, 0);
  drawVersion(matrix, version);
}

function drawCodewords(matrix: Matrix, codewords: number[]): void {
  const size = matrix.size;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (!matrix.fixed[y][x] && i < codewords.length * 8) {
          matrix.modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
          i++;
        }
      }
    }
  }
}

function maskHits(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

// Masking twice with the same mask undoes it.
function applyMask(matrix: Matrix, mask: number): void {
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (!matrix.fixed[y][x] && maskHits(mask, x, y)) {
        matrix.modules[y][x] = !matrix.modules[y][x];
      }
    }
  }
}

// The standard's four penalty rules: long runs, 2 by 2 blocks, patterns
// that look like a finder, and the balance of dark and light. The mask
// with the lowest score is used.
export function maskPenalty(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  const addHistory = (run: number, history: number[]) => {
    if (history[0] === 0) run += size;
    history.pop();
    history.unshift(run);
  };
  const countFinderLike = (history: number[]) => {
    const n = history[1];
    const core =
      n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
    return (
      (core && history[0] >= n * 4 && history[6] >= n ? 1 : 0) +
      (core && history[6] >= n * 4 && history[0] >= n ? 1 : 0)
    );
  };
  const finish = (dark: boolean, run: number, history: number[]) => {
    if (dark) {
      addHistory(run, history);
      run = 0;
    }
    addHistory(run + size, history);
    return countFinderLike(history);
  };
  const scoreLine = (at: (i: number) => boolean) => {
    let color = false;
    let run = 0;
    const history = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < size; i++) {
      if (at(i) === color) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score++;
      } else {
        addHistory(run, history);
        if (!color) score += countFinderLike(history) * 40;
        color = at(i);
        run = 1;
      }
    }
    score += finish(color, run, history) * 40;
  };
  for (let y = 0; y < size; y++) scoreLine((x) => modules[y][x]);
  for (let x = 0; x < size; x++) scoreLine((y) => modules[y][x]);

  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const color = modules[y][x];
      if (
        color === modules[y][x + 1] &&
        color === modules[y + 1][x] &&
        color === modules[y + 1][x + 1]
      ) {
        score += 3;
      }
    }
  }

  let dark = 0;
  for (const row of modules) for (const cell of row) if (cell) dark++;
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

// Makes the smallest QR code that holds the text at the level asked for,
// with the mask that scores lowest, or with the mask given (0 to 7). Throws
// when the text needs more than version 10.
export function makeQrCode(text: string, level: QrLevel = "M", mask?: number): QrCode {
  if (mask !== undefined && !(Number.isInteger(mask) && mask >= 0 && mask <= 7)) {
    throw new RangeError("The mask must be a whole number from 0 to 7.");
  }
  const bytes = utf8(text);
  let version = 1;
  let data: number[] | null = null;
  for (; version <= MAX_QR_VERSION; version++) {
    data = encodeData(bytes, version, level);
    if (data !== null) break;
  }
  if (data === null) throw new RangeError("The text is too long for this QR code.");

  const matrix = new Matrix(version * 4 + 17);
  drawFixedPatterns(matrix, version, level);
  drawCodewords(matrix, withErrorCorrection(data, version, level));

  let best = mask ?? 0;
  let bestScore = Infinity;
  for (let candidate = 0; candidate < 8 && mask === undefined; candidate++) {
    applyMask(matrix, candidate);
    drawFormat(matrix, level, candidate);
    const score = maskPenalty(matrix.modules);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
    applyMask(matrix, candidate);
  }
  applyMask(matrix, best);
  drawFormat(matrix, level, best);
  return { version, size: matrix.size, level, mask: best, modules: matrix.modules };
}

export type QrSvgOptions = {
  dark?: string;
  light?: string;
  // Light modules around the code. The standard asks for 4.
  quietZone?: number;
  title?: string;
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// The code as an SVG that scales to any size: one path of dark runs on a
// light square.
export function qrSvg(code: QrCode, options: QrSvgOptions = {}): string {
  const { dark = "#010038", light = "#FFFFFF", quietZone = 4, title } = options;
  const full = code.size + quietZone * 2;
  let path = "";
  code.modules.forEach((row, y) => {
    let x = 0;
    while (x < code.size) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < code.size && row[x]) x++;
      path += `M${start + quietZone} ${y + quietZone}h${x - start}v1h${start - x}z`;
    }
  });
  const label = title
    ? `role="img" aria-label="${escapeXml(title)}"><title>${escapeXml(title)}</title>`
    : `aria-hidden="true">`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" ` +
    `shape-rendering="crispEdges" ${label}` +
    `<rect width="${full}" height="${full}" fill="${light}"/>` +
    `<path d="${path}" fill="${dark}"/></svg>`
  );
}
