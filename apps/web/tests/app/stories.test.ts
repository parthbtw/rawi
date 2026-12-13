import { describe, expect, it } from "vitest";
import { SAMPLE_CLIPS } from "@/lib/clip/samples";
import { SAVED_ENGLISH_MODEL, STORIES, storyById } from "@/lib/stories";

describe("saved stories", () => {
  it("has saved captions for every sample clip, in the same order", () => {
    expect(STORIES.map((story) => story.id)).toEqual(SAMPLE_CLIPS.map((clip) => clip.id));
  });

  it("says which model wrote the captions and when", () => {
    for (const story of STORIES) {
      expect(story.captions.model_id).not.toBe("");
      expect(story.captions.written_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(SAVED_ENGLISH_MODEL).not.toBe("");
  });

  it("keeps lines in time order inside the clip, each with an English line", () => {
    for (const story of STORIES) {
      expect(story.segments.length).toBeGreaterThan(0);
      let last = -1;
      for (const segment of story.segments) {
        expect(segment.start).toBeGreaterThanOrEqual(last);
        expect(segment.end).toBeGreaterThan(segment.start);
        expect(segment.end).toBeLessThanOrEqual(story.duration + 0.5);
        expect(segment.text.trim()).not.toBe("");
        expect(segment.en?.trim()).toBeTruthy();
        last = segment.start;
      }
    }
  });

  it("lists the heritage words heard in a story", () => {
    const heritage = storyById("heritage-2");
    expect(heritage?.termIds.length).toBeGreaterThan(0);
    expect(storyById("no-such-story")).toBeUndefined();
  });
});
