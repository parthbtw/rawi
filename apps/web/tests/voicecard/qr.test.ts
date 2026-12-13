// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type QrCode,
  type QrLevel,
  formatBits,
  makeQrCode,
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
