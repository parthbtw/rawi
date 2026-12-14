// @vitest-environment node
import { describe, expect, it } from "vitest";
import { originFrom, PRODUCTION_ORIGIN } from "@/lib/voicecard/origin";
import { CARDS_PER_SHEET, MAX_PRINT_CARDS, printIds, printSheets } from "@/lib/voicecard/print";

const ID = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("printIds", () => {
  it("reads a comma separated list, each id once", () => {
    expect(printIds(`${ID}, example-heritage-2,${ID}`)).toEqual([ID, "example-heritage-2"]);
  });

  it("reads the list when the query repeats ids=", () => {
    expect(printIds([ID, "example-heritage-2"])).toEqual([ID, "example-heritage-2"]);
  });

  it("drops what cannot be a card id", () => {
    expect(printIds("../secret,<b>,,a b,x".concat("y".repeat(64)))).toEqual([]);
    expect(printIds(undefined)).toEqual([]);
    expect(printIds("")).toEqual([]);
  });

  it("prints at most a few cards", () => {
    const many = Array.from({ length: MAX_PRINT_CARDS + 3 }, (_, i) => `example-${i}`);
    expect(printIds(many.join(","))).toEqual(many.slice(0, MAX_PRINT_CARDS));
  });
});

describe("printSheets", () => {
  it("fills a sheet with copies of a single card", () => {
    expect(printSheets(["a"])).toEqual([Array.from({ length: CARDS_PER_SHEET }, () => "a")]);
  });

  it("prints several cards once each, four to a sheet", () => {
    expect(printSheets(["a", "b"])).toEqual([["a", "b"]]);
    expect(printSheets(["a", "b", "c", "d", "e"])).toEqual([["a", "b", "c", "d"], ["e"]]);
    expect(printSheets([])).toEqual([]);
  });
});

describe("originFrom", () => {
  const from = (headers: Record<string, string>) => originFrom((name) => headers[name] ?? null);

  it("uses the host the visitor reached", () => {
    expect(from({ "x-forwarded-host": "rawi-captions.vercel.app", host: "internal" })).toBe(
      "https://rawi-captions.vercel.app",
    );
    expect(from({ host: "localhost:3000", "x-forwarded-proto": "http" })).toBe("http://localhost:3000");
  });

  it("falls back to the production address for a host that is not a host name", () => {
    expect(from({ host: "evil.example/path" })).toBe(PRODUCTION_ORIGIN);
    expect(from({ host: "a b" })).toBe(PRODUCTION_ORIGIN);
    expect(from({})).toBe(PRODUCTION_ORIGIN);
  });
});
