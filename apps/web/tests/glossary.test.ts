import { describe, expect, it } from "vitest";
import glossary from "@rawi/glossary";

describe("glossary package", () => {
  it("can be imported by the web app", () => {
    expect(glossary.version).toBe(1);
    expect(Array.isArray(glossary.terms)).toBe(true);
  });
});
