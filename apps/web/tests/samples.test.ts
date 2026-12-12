import { describe, expect, it } from "vitest";
import {
  SAMPLE_CLIPS,
  SOURCE_LABELS,
  SOURCE_LINKS,
  SOURCE_NOTES,
  formatTime,
  sampleUrl,
} from "@/lib/clip/samples";
import seed from "@/lib/translate/seed.json";

describe("sample clips", () => {
  it("says that synthetic speech was not checked by a native speaker", () => {
    expect(SOURCE_NOTES.synthetic).toContain("Synthetic speech");
    expect(SOURCE_NOTES.synthetic).toContain("not checked by a native speaker");
  });

  it("credits Mixat and says its clips are for playback only", () => {
    expect(SOURCE_NOTES.mixat).toContain("Maryam Khalifa Al Ali and Hanan Aldarmaki");
    expect(SOURCE_NOTES.mixat).toContain("CC BY-NC-SA 4.0");
    expect(SOURCE_NOTES.mixat).toContain("playback only");
    expect(SOURCE_NOTES.mixat).toContain(
      "chosen examples where general speech models go wrong, not a sample of typical accuracy",
    );
  });

  it("links to the Mixat dataset and its licence and says what was changed", () => {
    const hrefs = SOURCE_LINKS.mixat.map((link) => link.href);
    expect(hrefs).toContain("https://huggingface.co/datasets/sqrk/mixat-tri");
    expect(hrefs).toContain("https://creativecommons.org/licenses/by-nc-sa/4.0/");
    for (const link of SOURCE_LINKS.mixat) {
      expect(link.label.trim().length).toBeGreaterThan(0);
    }
    expect(SOURCE_NOTES.mixat).toContain("converted to mono 16 bit WAV");
    expect(SOURCE_NOTES.mixat).toContain("under the same licence");
    expect(SOURCE_LINKS.synthetic).toEqual([]);
  });

  it("gives every sample a unique id, a WAV file and a known source", () => {
    const ids = SAMPLE_CLIPS.map((sample) => sample.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const sample of SAMPLE_CLIPS) {
      expect(sample.file).toMatch(/^[a-z0-9-]+\.wav$/);
      expect(SOURCE_NOTES[sample.source]).toBeTruthy();
      expect(SOURCE_LABELS[sample.source]).toBeTruthy();
    }
  });

  it("starts with a synthetic heritage clip and names Mixat clips by row position", () => {
    // The deployed check builds its large file from the first sample.
    expect(SAMPLE_CLIPS[0].source).toBe("synthetic");
    const mixat = SAMPLE_CLIPS.filter((sample) => sample.source === "mixat");
    expect(mixat.length).toBeGreaterThan(0);
    for (const sample of mixat) {
      expect(sample.id).toMatch(/^mixat-test-\d{5}$/);
      expect(sample.file).toBe(`${sample.id}.wav`);
    }
  });

  it("keeps saved sample translations as caption lines with plain English", () => {
    const entries = Object.entries(seed as Record<string, string>);
    expect(entries.length).toBeGreaterThan(0);
    // Most lines are Arabic. A speaker who switches to English can fill a
    // whole caption line, and that line is saved too.
    const arabicLines = entries.filter(([line]) => /[\u0621-\u064A]/.test(line));
    expect(arabicLines.length).toBeGreaterThan(entries.length / 2);
    for (const [arabic, english] of entries) {
      expect(arabic).toBe(arabic.trim());
      expect(arabic).not.toMatch(/\s{2,}/);
      expect(arabic.length).toBeGreaterThan(0);
      expect(english.trim().length).toBeGreaterThan(0);
      expect(english).not.toMatch(/[\u0600-\u06FF]/);
    }
  });

  it("builds the sample address with or without a trailing slash", () => {
    const sample = SAMPLE_CLIPS[0];
    expect(sampleUrl("https://files.example/samples", sample)).toBe(
      `https://files.example/samples/${sample.file}`,
    );
    expect(sampleUrl("https://files.example/samples//", sample)).toBe(
      `https://files.example/samples/${sample.file}`,
    );
  });

  it("formats clip times as minutes and seconds", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.9)).toBe("1:05");
    expect(formatTime(-3)).toBe("0:00");
  });
});
