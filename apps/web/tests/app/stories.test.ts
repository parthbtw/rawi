import { describe, expect, it } from "vitest";
import { SAMPLE_CLIPS } from "@/lib/clip/samples";
import { SAVED_ENGLISH_MODEL, STORIES, storyById, termIdsIn, termIdsOf } from "@/lib/stories";
import { FINE_TUNED_ID } from "@/lib/stories/refresh";
import seed from "@/lib/translate/seed.json";

// The frozen fine-tuned model that live runs since 13 December 2026.
const LIVE_REVISION = "13b28de7bbe81c08aad6e7defa603227b963b16f";
const SEED = seed as Record<string, string>;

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

  it("plays the live fine-tuned model's captions with the stored English, untouched", () => {
    for (const story of STORIES) {
      expect(story.captions.model_id).toBe(FINE_TUNED_ID);
      expect(story.captions.model_name).toBe("fine-tuned");
      expect(story.captions.model_revision).toBe(LIVE_REVISION);
      for (const segment of story.segments) expect(segment.en).toBe(SEED[segment.text]);
    }
  });

  it("lists the heritage words heard in a story, first heard first, once each", () => {
    expect(storyById("heritage-2")?.termIds).toEqual(["bisht", "saloona", "kanaad"]);
    expect(termIdsIn("الكنعد والبشت والكنعد")).toEqual(["kanaad", "bisht"]);
    expect(termIdsOf([{ text: "الكنعد والبشت" }, { text: "البشت والصالونة والكنعد" }])).toEqual([
      "kanaad",
      "bisht",
      "saloona",
    ]);
    expect(termIdsOf([{ text: "هالشي وايد صعب" }])).toEqual([]);
    expect(storyById("no-such-story")).toBeUndefined();
  });
});
