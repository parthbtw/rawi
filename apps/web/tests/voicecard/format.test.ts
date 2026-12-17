// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fill, formatDay, lineStartTimes, scriptLang } from "@/lib/voicecard/format";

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

describe("lineStartTimes", () => {
  it("gives whole seconds when every line starts in a second of its own", () => {
    expect(lineStartTimes([0.2, 1, 2.5, 61.4])).toEqual(["0:00", "0:01", "0:02", "1:01"]);
    expect(lineStartTimes([])).toEqual([]);
  });

  it("gives tenths to lines that start in the same second, and only to them", () => {
    // Two lines starting at 1.0 and 1.6 seconds both read 0:01 before.
    expect(lineStartTimes([0.2, 1, 1.6, 3.2])).toEqual(["0:00", "0:01.0", "0:01.6", "0:03"]);
    expect(lineStartTimes([61.2, 61.7, 62.05])).toEqual(["1:01.2", "1:01.7", "1:02"]);
  });

  it("goes finer when tenths still match", () => {
    expect(lineStartTimes([1.62, 1.68])).toEqual(["0:01.62", "0:01.68"]);
    expect(lineStartTimes([1.601, 1.602, 1.7])).toEqual(["0:01.601", "0:01.602", "0:01.700"]);
  });

  it("cuts off rather than rounds, so a time stays in its second, and keeps exact milliseconds", () => {
    expect(lineStartTimes([4.35, 4.99])).toEqual(["0:04.3", "0:04.9"]);
    // 4.35 times 100 is 434.99999999999994 in floating point.
    expect(lineStartTimes([4.35, 4.36])).toEqual(["0:04.35", "0:04.36"]);
  });

  it("lets only lines that start at the very same moment share a time", () => {
    expect(lineStartTimes([1, 1])).toEqual(["0:01", "0:01"]);
    expect(lineStartTimes([1, 1, 1.5])).toEqual(["0:01.0", "0:01.0", "0:01.5"]);
  });
});
