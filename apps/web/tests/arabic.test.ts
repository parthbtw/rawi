import { describe, expect, it } from "vitest";
import { normalise, normaliseWithSources } from "@/lib/arabic/normalise";
import { buildTermPatterns, findTermSpans, splitCaption } from "@/lib/glossary/match";
import vectors from "./fixtures/eval-vectors.json";

// The fixture was produced by the Python eval package, so these tests keep
// the TypeScript port in step with the metric.

describe("Arabic normaliser", () => {
  it.each(vectors.normalise.map((vector, index) => [index, vector] as const))(
    "matches the eval package on vector %i",
    (_, vector) => {
      expect(normalise(vector.input)).toBe(vector.expected);
    },
  );

  it("remembers which original character each kept character came from", () => {
    const fatha = String.fromCodePoint(0x064e);
    const original = `  a${fatha}B, c`;
    const { text, sources } = normaliseWithSources(original);
    expect(text).toBe("ab c");
    expect(sources).toHaveLength(text.length);
    expect(original[sources[0]]).toBe("a");
    expect(original[sources[1]]).toBe("B");
    expect(original[sources[3]]).toBe("c");
  });
});

describe("heritage term matching", () => {
  it.each(vectors.matches.map((vector, index) => [index, vector] as const))(
    "finds the same terms as the eval package in stub line %i",
    (_, vector) => {
      const found: Record<string, number> = {};
      for (const span of findTermSpans(vector.input)) {
        found[span.termId] = (found[span.termId] ?? 0) + 1;
      }
      expect(found).toEqual(vector.terms);
    },
  );

  const word = (...codes: number[]) => String.fromCodePoint(...codes);
  // "mzayna" and "tmr" spelled out by code point.
  const mazayna = word(0x0645, 0x0632, 0x0627, 0x064a, 0x0646, 0x0629);
  const tamr = word(0x062a, 0x0645, 0x0631);
  const patterns = buildTermPatterns([
    { id: "mazayna", term: mazayna, variants: [] },
    { id: "tamr", term: tamr, variants: [] },
    { id: "mazayna-tamr", term: `${mazayna} ${tamr}`, variants: [] },
  ]);
  const wa = word(0x0648);
  const al = word(0x0627, 0x0644);
  const kaf = word(0x0643);

  it("matches a term that carries the particles for and and the", () => {
    const text = `x ${wa}${al}${mazayna} y`;
    const spans = findTermSpans(text, patterns);
    expect(spans).toHaveLength(1);
    expect(spans[0].termId).toBe("mazayna");
    expect(text.slice(spans[0].start, spans[0].end)).toBe(`${wa}${al}${mazayna}`);
  });

  it("does not match inside a longer word", () => {
    expect(findTermSpans(`${mazayna}${kaf}`, patterns)).toEqual([]);
    expect(findTermSpans(`${word(0x064a)}${tamr}`, patterns)).toEqual([]);
  });

  it("keeps the longer term where two overlap", () => {
    const spans = findTermSpans(`${mazayna} ${tamr}`, patterns);
    expect(spans.map((span) => span.termId)).toEqual(["mazayna-tamr"]);
  });

  it("finds two terms next to each other", () => {
    const spans = findTermSpans(`${tamr} ${mazayna}`, patterns);
    expect(spans.map((span) => span.termId)).toEqual(["tamr", "mazayna"]);
  });

  it("highlights the original text, with its diacritics and punctuation kept", () => {
    const fatha = word(0x064e);
    const withMarks = tamr[0] + fatha + tamr.slice(1) + fatha;
    const text = `(${withMarks})!`;
    const spans = findTermSpans(text, patterns);
    expect(spans).toHaveLength(1);
    expect(text.slice(spans[0].start, spans[0].end)).toBe(withMarks);
    const parts = splitCaption(text, spans);
    expect(parts.map((part) => part.text).join("")).toBe(text);
    expect(parts.map((part) => part.kind)).toEqual(["text", "term", "text"]);
  });

  it("returns nothing for text without terms", () => {
    expect(findTermSpans("hello world", patterns)).toEqual([]);
    expect(findTermSpans("", patterns)).toEqual([]);
  });
});
