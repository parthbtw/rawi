import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { Mark } from "@/components/ui";
import { makeIcons } from "@/design/icons";
import * as markModule from "@/design/mark";
import { angleForLoudness, MARK_SHAPES, markAspect, markHeight, markPaths, OPEN_ANGLE, SMALL_MARK_BELOW } from "@/design/mark";
import * as tokenModule from "@/design/tokens";

const web = join(__dirname, "..", "..");
const logoDir = join(web, "..", "..", "docs", "design", "logo");

afterEach(cleanup);

function pngSize(path: string): { width: number; height: number } {
  const header = readFileSync(path);
  expect(header.subarray(1, 4).toString("latin1")).toBe("PNG");
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

describe("the mark's geometry", () => {
  it("opens the diamond to 45 degrees and folds it to a flat line", () => {
    const shape = MARK_SHAPES.full;
    const [openTop, openBottom] = markPaths(shape, OPEN_ANGLE);
    expect(openTop).toBe("M0 0H5L9 -4L13 0H18");
    expect(openBottom).toBe("M4.5 0H5L9 4L13 0H13.5");
    const [flatTop] = markPaths(shape, 0);
    expect(flatTop).toBe("M0 0H5L9 0L13 0H18");
  });

  it("keeps one stroke weight, a wide shape and a thicker small version", () => {
    expect(MARK_SHAPES.full).toEqual({ width: 18, diamond: 4 });
    expect(MARK_SHAPES.small).toEqual({ width: 11, diamond: 3 });
    // Wide: much wider than tall, like the reference language asks.
    expect(markAspect("full")).toBeLessThan(0.6);
    expect(markHeight(MARK_SHAPES.full)).toBeCloseTo(8 + Math.SQRT2 + 0.2, 6);
    // At the same drawn width the small mark's stroke is thicker.
    expect(1 / MARK_SHAPES.small.width).toBeGreaterThan(1 / MARK_SHAPES.full.width);
  });

  it("maps loudness to the angle between the floor and the ceiling", () => {
    const rms = (db: number) => 10 ** (db / 20);
    expect(angleForLoudness(0)).toBe(0);
    expect(angleForLoudness(rms(-70))).toBe(0);
    expect(angleForLoudness(rms(-55))).toBeCloseTo(0, 6);
    expect(angleForLoudness(rms(-12))).toBeCloseTo(45, 6);
    expect(angleForLoudness(rms(-3))).toBe(45);
    expect(angleForLoudness(rms(-30))).toBeGreaterThan(angleForLoudness(rms(-40)));
  });

  it("uses the small shape below 32 px and the full one from 32 px", () => {
    const { container, rerender } = render(<Mark width={SMALL_MARK_BELOW - 1} decorative />);
    const box = () => container.querySelector("svg")?.getAttribute("viewBox") ?? "";
    expect(box().split(" ")[2]).toBe(String(MARK_SHAPES.small.width));
    rerender(<Mark width={SMALL_MARK_BELOW} decorative />);
    expect(box().split(" ")[2]).toBe(String(MARK_SHAPES.full.width));
  });

  it("is named Rawi for screen readers unless text beside it says so", () => {
    const { getByRole, container, rerender } = render(<Mark width={48} />);
    expect(getByRole("img").getAttribute("aria-label")).toBe("Rawi");
    rerender(<Mark width={48} decorative />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("logo files and app icons", () => {
  const icons = makeIcons(markModule, tokenModule);

  it("match the drawings in design/icons.ts (run pnpm design:icons after a change)", () => {
    for (const [name, svg] of Object.entries(icons.LOGO_FILES)) {
      expect(readFileSync(join(logoDir, name), "utf8"), name).toBe(`${svg}\n`);
    }
    expect(readFileSync(join(web, "app", "icon.svg"), "utf8")).toBe(`${icons.FAVICON_SVG}\n`);
  });

  it("keep the maskable mark inside the safe circle", () => {
    // The safe zone is a circle of 40 percent of the icon around its middle;
    // the mark is flat enough that its half width must stay inside it.
    expect(icons.ICON_MARK_SHARE.maskable / 2).toBeLessThanOrEqual(0.4);
  });

  it("are PNG files of the declared sizes", () => {
    const data = manifest();
    const icons192 = data.icons ?? [];
    for (const icon of icons192) {
      const { width, height } = pngSize(join(web, "public", icon.src));
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
    expect(icons192.some((icon) => icon.purpose === "maskable")).toBe(true);
    expect(icons192.filter((icon) => icon.purpose === "any").map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);
    expect(pngSize(join(web, "app", "apple-icon.png"))).toEqual({ width: 180, height: 180 });
  });

  it("put 16, 32 and 48 px pictures in favicon.ico", () => {
    const ico = readFileSync(join(web, "app", "favicon.ico"));
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico.readUInt8(6 + 16 * i));
    expect(sizes).toEqual([16, 32, 48]);
    for (let i = 0; i < count; i++) {
      const length = ico.readUInt32LE(6 + 16 * i + 8);
      const offset = ico.readUInt32LE(6 + 16 * i + 12);
      const picture = ico.subarray(offset, offset + length);
      expect(picture.subarray(1, 4).toString("latin1")).toBe("PNG");
      expect(picture.readUInt32BE(16)).toBe(sizes[i]);
    }
  });
});
