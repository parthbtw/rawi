// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fill, formatDay, scriptLang } from "@/lib/voicecard/format";

describe("fill", () => {
  it("fills each slot it has a value for", () => {
    expect(fill("Salam {name}, I listened: {url}", { name: "Umm Saeed", url: "https://x/card/1" })).toBe(
      "Salam Umm Saeed, I listened: https://x/card/1",
    );
  });

  it("leaves a slot without a value as it is, even one named like an object key", () => {
    expect(fill("{name} {constructor} {toString}", { name: "A" })).toBe("A {constructor} {toString}");
  });

  it("does not read slots inside the values it puts in", () => {
    expect(fill("{name}", { name: "{url}", url: "nope" })).toBe("{url}");
  });
});

describe("formatDay", () => {
  it("writes the day in Dubai time, so late evening UTC is already the next day", () => {
    expect(formatDay("2026-12-13T21:30:00Z", "en")).toBe("14 December 2026");
    expect(formatDay("2026-12-13T19:59:00Z", "en")).toBe("13 December 2026");
  });

  it("keeps Western digits in Arabic", () => {
    const day = formatDay("2026-12-13T21:30:00Z", "ar");
    expect(day).toContain("14");
    expect(day).toContain("2026");
    expect(day).toMatch(/ديسمبر/);
    expect(day).not.toMatch(/[٠-٩]/);
  });

  it("gives an empty string for a time it cannot read", () => {
    expect(formatDay("yesterday", "en")).toBe("");
  });
});

describe("scriptLang", () => {
  it("names the script the letters are in", () => {
    expect(scriptLang("أم سعيد")).toBe("ar");
    expect(scriptLang("Umm Saeed")).toBe("en");
    expect(scriptLang("Umm Saeed أم سعيد")).toBe("ar");
  });

  it("says nothing for text without letters", () => {
    expect(scriptLang("050 123 4567")).toBeUndefined();
    expect(scriptLang("\u{1F42A}")).toBeUndefined();
  });
});
