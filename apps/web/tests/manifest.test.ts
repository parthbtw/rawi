import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const publicDir = join(__dirname, "..", "public");

// Reads the width and height stored in a PNG header.
function pngSize(path: string): { width: number; height: number } {
  const header = readFileSync(path);
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

describe("web app manifest", () => {
  const data = manifest();

  it("has the fields a browser needs to offer installation", () => {
    expect(data.name).toBe("Rawi");
    expect(data.short_name).toBe("Rawi");
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
  });

  it("declares 192 and 512 pixel icons that exist at the declared size", () => {
    const icons = data.icons ?? [];
    const sizes = icons.map((icon) => icon.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    for (const icon of icons) {
      const file = join(publicDir, icon.src);
      expect(existsSync(file)).toBe(true);
      const { width, height } = pngSize(file);
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
  });

  it("ships the service worker and its offline fallback page", () => {
    const worker = readFileSync(join(publicDir, "sw.js"), "utf8");
    expect(worker).toContain("/offline.html");
    expect(existsSync(join(publicDir, "offline.html"))).toBe(true);
  });
});
