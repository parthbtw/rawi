import { describe, expect, it } from "vitest";
import {
  answerProblem,
  FINE_TUNED_ID,
  modelNameFor,
  refreshStory,
  type TranscribeAnswer,
  VERSION_ZERO_ID,
} from "@/lib/stories/refresh";

const health = { model_id: FINE_TUNED_ID, model_revision: "13b28de7bbe81c08aad6e7defa603227b963b16f" };

function answer(segments: TranscribeAnswer["segments"], modelId = FINE_TUNED_ID): TranscribeAnswer {
  return { model_id: modelId, duration: 10.4, segments };
}

const good = answer([
  { id: 0, start: 0.1, end: 2.4, text: "العريس لبس البشت يوم عرسه." },
  { id: 1, start: 3.0, end: 6.2, text: "سطر بلا ترجمة." },
]);

describe("saving fresh story captions", () => {
  it("names the two models in plain words", () => {
    expect(modelNameFor(VERSION_ZERO_ID)).toBe("version 0");
    expect(modelNameFor(FINE_TUNED_ID)).toBe("fine-tuned");
    expect(modelNameFor("someone/else")).toBe("someone/else");
  });

  it("refuses answers that must not be saved as a story", () => {
    expect(answerProblem(good, health)).toBeNull();
    expect(answerProblem(answer(good.segments, "stub"), { model_id: "stub", model_revision: null })).toMatch(/stub/);
    expect(answerProblem(answer(good.segments, VERSION_ZERO_ID), health)).toMatch(/\/health names/);
    expect(answerProblem(answer([]), health)).toMatch(/no caption lines/);
    expect(answerProblem({ ...good, duration: 0 }, health)).toMatch(/no duration/);
    expect(answerProblem({ ...good, duration: Number.NaN }, health)).toMatch(/no duration/);
    expect(answerProblem({ model_id: FINE_TUNED_ID, segments: good.segments } as TranscribeAnswer, health)).toMatch(
      /no duration/,
    );
    expect(answerProblem(answer([{ id: 0, start: 0, end: 1, text: "" }]), health)).toMatch(/line 0 is empty/);
    expect(answerProblem(answer([{ id: 0, start: 0, end: 1, text: "   " }]), health)).toMatch(/line 0 is empty/);
    expect(
      answerProblem(
        answer([
          { id: 0, start: 0, end: 1, text: "x" },
          { id: 1, start: 1, end: 2, text: "\u00a0 \n" },
        ]),
        health,
      ),
    ).toMatch(/line 1 is empty/);
    expect(answerProblem(answer([{ id: 1, start: 0, end: 1, text: "x" }]), health)).toMatch(/has id/);
    expect(answerProblem(answer([{ id: 0, start: 1, end: 1, text: "x" }]), health)).toMatch(/ends before/);
    expect(
      answerProblem(
        answer([
          { id: 0, start: 0, end: 2, text: "x" },
          { id: 1, start: 1.5, end: 3, text: "y" },
        ]),
        health,
      ),
    ).toMatch(/starts before/);
  });

  it("keeps the lines unchanged, adds stored English and lists lines without it", () => {
    const english = { "العريس لبس البشت يوم عرسه.": "The groom wore the bisht on his wedding day." };
    const { story, missingEnglish } = refreshStory("heritage-2", good, health, english, "2026-12-14");
    expect(story.captions).toEqual({
      model_id: FINE_TUNED_ID,
      model_name: "fine-tuned",
      written_on: "2026-12-14",
      model_revision: health.model_revision,
    });
    expect(story.duration).toBe(10.4);
    expect(story.segments[0]).toEqual({ ...good.segments[0], en: "The groom wore the bisht on his wedding day." });
    expect(story.segments[1].en).toBeNull();
    expect(missingEnglish).toEqual(["سطر بلا ترجمة."]);
  });
});
