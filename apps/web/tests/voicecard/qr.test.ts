// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type QrCode,
  type QrLevel,
  formatBits,
  makeQrCode,
  maskPenalty,
  qrSvg,
  versionBits,
} from "@/lib/voicecard/qr";

const CARD_URL = "https://rawi-captions.vercel.app/card/0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";

function fingerprint(code: QrCode): string {
  const rows = code.modules.map((row) => row.map((dark) => (dark ? "1" : "0")).join(""));
  return createHash("sha256").update(rows.join("\n")).digest("hex");
}

// The 15 format bits read from the first copy, around the top left finder.
function formatFromFirstCopy(code: QrCode): number {
  const at = (x: number, y: number) => (code.modules[y][x] ? 1 : 0);
  const bits = [
    at(8, 0), at(8, 1), at(8, 2), at(8, 3), at(8, 4), at(8, 5), at(8, 7), at(8, 8), at(7, 8),
    at(5, 8), at(4, 8), at(3, 8), at(2, 8), at(1, 8), at(0, 8),
  ];
  return bits.reduce((value, bit, i) => value | (bit << i), 0);
}

// The second copy, split between the top right and bottom left finders.
function formatFromSecondCopy(code: QrCode): number {
  const size = code.size;
  const at = (x: number, y: number) => (code.modules[y][x] ? 1 : 0);
  let value = 0;
  for (let i = 0; i < 8; i++) value |= at(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) value |= at(8, size - 15 + i) << i;
  return value;
}

function isFinder(code: QrCode, left: number, top: number): boolean {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      if (code.modules[top + dy][left + dx] !== (ring !== 2)) return false;
    }
  }
  return true;
}

// Codes made by the original library this encoder is adapted from (Project
// Nayuki's qrcodegen 1.8.0, byte mode, versions 1 to 10, no level boost):
// the text, the level, then the version, the mask and the fingerprint of
// the modules. Between them they use every mask, level and version.
const numbered = (n: number) =>
  `https://rawi-captions.vercel.app/card/${n}${"-".repeat(Math.max(0, n - 40))}`;
const REFERENCE_CODES: [string, QrLevel, number, number, string][] = [
  ["Rawi", "L", 1, 0, "e0b0e2405a7340b2dea0cdcacf8b02e11db50004001efca6186b0efb19ccd80e"],
  ["راوي", "Q", 1, 2, "18d3012c7d753248c3dec9119ccc78ca1986ad2c26a644c2ebbdbcf69878ba13"],
  ["x".repeat(20), "M", 2, 3, "9957f3c72699d0a7f65da9fb279c5585bf38628d506af00f6a076ff80afdd395"],
  [numbered(1), "L", 3, 0, "2b9098b54e7b1239516e636d6400d2a351b3695e3b094e2b4b77eeedadd6d74d"],
  [numbered(1), "M", 3, 2, "4ad367e274ce72c940a9265c7fd4f7348c662b2dda0f8caebc9daa9daf69c29b"],
  [numbered(1), "Q", 4, 0, "bece26bbfd5c3d99bbf78d7190116c2d178ed39f883566330f9484526276879d"],
  [numbered(1), "H", 5, 3, "ae53f60b79cf4cfc84b681e87db1f0785b354558c79b15009198ae196e07a723"],
  [numbered(2), "L", 3, 5, "c7758629e1ce9c779eb4d1cf68519955986e0ce5559a9255ea0d7976a4d7448d"],
  [numbered(2), "H", 5, 7, "2cacf543c68a063f398417fb8fecb9b90b2f6a208da40fd8d4f8c68818495458"],
  [numbered(4), "M", 3, 4, "17d3a6680509fce1d656f41b6d7d6735b80145340da04a55e1ab1ebaeec746ed"],
  [numbered(5), "H", 5, 6, "d1f132227677d63ba0c9e8709ca7cbf11031e2e454eef8a6c04b05ace03706e6"],
  [numbered(45), "H", 6, 6, "a2bcaf0503602b5238af38eef42141835320ba16ba57bd2825377e9b1fa8c05f"],
  [numbered(49), "H", 6, 1, "6aa6f124614d448d842cf98f95b5a1d5554441fccabeb25dc1fdd407a672334e"],
  [numbered(59), "H", 7, 6, "496aec941332ed660e3922aec06ff35eee3c911f26a3e793bc75f8200f552ecd"],
  [numbered(65), "H", 8, 2, "8d2ac8e8090fdae7bc214f0ede10731b79574f32ca69be4409b495f1002fcb78"],
  [numbered(85), "H", 9, 1, "0841aee302197729e10db578e2c02a3348840efad14e1e9e23885664352da4e7"],
  [numbered(99), "H", 10, 2, "1e8e394ee599cae9d1f66f31854d7d059ef558b1fe63ff133a8e19f2a5ee83bd"],
];

// The original library's penalty for each of the 8 masks of a code.
const REFERENCE_PENALTIES: [string, QrLevel, number[]][] = [
  [CARD_URL, "M", [1915, 1982, 1540, 1859, 1789, 1811, 1671, 1757]],
  ["Rawi", "L", [1077, 1226, 1122, 1131, 1205, 1160, 1131, 1216]],
  ["x".repeat(122), "M", [1678, 1869, 1822, 2263, 2275, 1950, 2068, 2164]],
  ["العريس لبس البشت يوم عرسه.", "H", [1916, 2071, 2208, 2268, 2062, 1995, 2053, 1915]],
];

describe("makeQrCode against the original library", () => {
  it("makes the same codes, module for module", () => {
    for (const [text, level, version, mask, hash] of REFERENCE_CODES) {
      const code = makeQrCode(text, level);
      expect([code.version, code.mask, fingerprint(code)], `${text} at ${level}`).toEqual([
        version,
        mask,
        hash,
      ]);
    }
  });

  it("scores every mask the same, all four rules together, and keeps the lowest", () => {
    for (const [text, level, penalties] of REFERENCE_PENALTIES) {
      const scores = penalties.map((_, mask) => maskPenalty(makeQrCode(text, level, mask).modules));
      expect(scores, `${text} at ${level}`).toEqual(penalties);
      expect(makeQrCode(text, level).mask).toBe(scores.indexOf(Math.min(...scores)));
    }
  });

  it("refuses a mask that does not exist", () => {
    for (const mask of [-1, 8, 1.5, Number.NaN]) {
      expect(() => makeQrCode("Rawi", "L", mask)).toThrow(RangeError);
    }
  });
});

describe("maskPenalty", () => {
  it("adds up the standard's four rules on small grids", () => {
    // All light, 21 by 21: each of the 42 lines is one run of 21 (3 + 16),
    // there are 400 2 by 2 blocks (3 each), and the balance is as far off
    // as it can be: (ceil(|0 * 20 - 441 * 10| / 441) - 1) * 10 = 90.
    const light = Array.from({ length: 21 }, () => new Array<boolean>(21).fill(false));
    expect(maskPenalty(light)).toBe(42 * 19 + 400 * 3 + 90);
    const dark = light.map((row) => row.map(() => true));
    expect(maskPenalty(dark)).toBe(42 * 19 + 400 * 3 + 90);
    // A checkerboard has no runs, no blocks and no finder look-alikes, and
    // 221 of 441 dark modules: (ceil(|4420 - 4410| / 441) - 1) * 10 = 0.
    const checker = light.map((row, y) => row.map((_, x) => (x + y) % 2 === 0));
    expect(maskPenalty(checker)).toBe(0);
  });
});

describe("makeQrCode", () => {
  it("picks the smallest version that holds the text", () => {
    // Byte capacities at level M from the standard: version 1 holds 14,
    // version 5 holds 84 and version 10 holds 213.
    expect(makeQrCode("x".repeat(14)).version).toBe(1);
    expect(makeQrCode("x".repeat(15)).version).toBe(2);
    expect(makeQrCode("x".repeat(84)).version).toBe(5);
    expect(makeQrCode("x".repeat(85)).version).toBe(6);
    expect(makeQrCode("x".repeat(213)).version).toBe(10);
    expect(() => makeQrCode("x".repeat(214))).toThrow(RangeError);
    expect(makeQrCode("x".repeat(119), "H").version).toBe(10);
    expect(() => makeQrCode("x".repeat(120), "H")).toThrow(RangeError);
    // A card's address fits version 5.
    const card = makeQrCode(CARD_URL);
    expect(card.version).toBe(5);
    expect(card.size).toBe(37);
  });

  it("draws the finders, timing lines and dark module where the standard puts them", () => {
    for (const text of [CARD_URL, "a", "x".repeat(150)]) {
      const code = makeQrCode(text);
      const size = code.size;
      expect(code.modules).toHaveLength(size);
      expect(isFinder(code, 0, 0)).toBe(true);
      expect(isFinder(code, size - 7, 0)).toBe(true);
      expect(isFinder(code, 0, size - 7)).toBe(true);
      for (let i = 8; i < size - 8; i++) {
        expect(code.modules[6][i]).toBe(i % 2 === 0);
        expect(code.modules[i][6]).toBe(i % 2 === 0);
      }
      expect(code.modules[size - 8][8]).toBe(true);
    }
  });

  it("writes the same format information twice, naming its level and mask", () => {
    for (const level of ["L", "M", "Q", "H"] as QrLevel[]) {
      const code = makeQrCode(CARD_URL, level);
      expect(code.level).toBe(level);
      expect(formatFromFirstCopy(code)).toBe(formatBits(level, code.mask));
      expect(formatFromSecondCopy(code)).toBe(formatBits(level, code.mask));
    }
  });

  it("matches the standard's format and version information tables", () => {
    // Format information with mask 0 for each level, and version
    // information for versions 7 to 10 (ISO/IEC 18004 annexes C and D).
    expect(formatBits("L", 0)).toBe(0b111011111000100);
    expect(formatBits("M", 0)).toBe(0b101010000010010);
    expect(formatBits("Q", 0)).toBe(0b011010101011111);
    expect(formatBits("H", 0)).toBe(0b001011010001001);
    expect(versionBits(7)).toBe(0x07c94);
    expect(versionBits(8)).toBe(0x085bc);
    expect(versionBits(9)).toBe(0x09a99);
    expect(versionBits(10)).toBe(0x0a4d3);
  });

  it("draws the version information in both corners from version 7 on", () => {
    // Version 7 holds 122 bytes at level M.
    const code = makeQrCode("x".repeat(122));
    expect(code.version).toBe(7);
    const bits = versionBits(7);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = code.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      expect(code.modules[b][a]).toBe(dark);
      expect(code.modules[a][b]).toBe(dark);
    }
  });

  it("gives the same code for the same text every time", () => {
    const first = makeQrCode(CARD_URL);
    expect(makeQrCode(CARD_URL)).toEqual(first);
    // Pinned after the code was read back by a real QR reader.
    expect(fingerprint(first)).toBe(
      "25298272a25a9b6ea6748f43c172419b810a19a23770eeb926b3607aa53cdc87",
    );
    expect(first.mask).toBe(2);
  });
});

describe("qrSvg", () => {
  it("draws the dark modules on a light square with a quiet zone of 4", () => {
    const code = makeQrCode(CARD_URL);
    const svg = qrSvg(code, { title: "Open the card" });
    expect(svg).toContain('viewBox="0 0 45 45"');
    expect(svg).toContain('role="img" aria-label="Open the card"><title>Open the card</title>');
    expect(svg).toContain('<rect width="45" height="45" fill="#FFFFFF"/>');
    expect(svg).toContain('fill="#010038"');
    const darkModules = code.modules.flat().filter(Boolean).length;
    const drawn = [...svg.matchAll(/h(\d+)v1h-\d+z/g)].reduce((sum, run) => sum + Number(run[1]), 0);
    expect(drawn).toBe(darkModules);
    expect(qrSvg(code, { title: "Open the card" })).toBe(svg);
  });

  it("can take other colours, no quiet zone and no label", () => {
    const svg = qrSvg(makeQrCode("a"), { dark: "#000000", light: "#A3CFE6", quietZone: 0 });
    expect(svg).toContain('viewBox="0 0 21 21"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('fill="#A3CFE6"');
    expect(qrSvg(makeQrCode("a"), { title: '<"&>' })).toContain("&lt;&quot;&amp;&gt;");
  });
});
