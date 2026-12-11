import { describe, expect, it } from "vitest";
import { SAMPLE_CLIPS, SOURCE_NOTES, formatTime, sampleUrl } from "@/lib/clip/samples";

describe("sample clips", () => {
  it("says that synthetic speech was not checked by a native speaker", () => {
    expect(SOURCE_NOTES.synthetic).toContain("Synthetic speech");
    expect(SOURCE_NOTES.synthetic).toContain("not checked by a native speaker");
  });

  it("credits Mixat and says its clips are for playback only", () => {
    expect(SOURCE_NOTES.mixat).toContain("Maryam Khalifa Al Ali and Hanan Aldarmaki");
    expect(SOURCE_NOTES.mixat).toContain("CC BY-NC-SA 4.0");
    expect(SOURCE_NOTES.mixat).toContain("playback only");
  });

  it("gives every sample a unique id, a WAV file and a known source", () => {
    const ids = SAMPLE_CLIPS.map((sample) => sample.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const sample of SAMPLE_CLIPS) {
      expect(sample.file).toMatch(/^[a-z0-9-]+\.wav$/);
      expect(SOURCE_NOTES[sample.source]).toBeTruthy();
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
