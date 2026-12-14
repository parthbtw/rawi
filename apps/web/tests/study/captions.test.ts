import { describe, expect, it } from "vitest";
import batch from "@/lib/study/batch.json";
import captionsData from "@/lib/study/captions.json";
import {
  batchRequests,
  captionFor,
  missingEnglish,
  type StudyCaptions,
  tidyArabic,
  tidyEnglish,
} from "@/lib/study/captions";
import draw from "@/lib/study/draw.json";
import { GENERAL_MODEL, RAWI_MODEL } from "@/lib/study/settings";
import seed from "@/lib/translate/seed.json";

const captions = captionsData as StudyCaptions;
const EM_DASH = String.fromCodePoint(0x2014);

describe("the study captions", () => {
  it("hold every study clip and reserve, with the transcript of each model", () => {
    expect(Object.keys(captions.clips)).toEqual([...draw.chosen, ...draw.reserves]);
    const models = Object.keys(captions.sources);
    expect(models).toContain(GENERAL_MODEL.key);
    expect(models).toContain(RAWI_MODEL.key);
    for (const [clip, byModel] of Object.entries(captions.clips)) {
      for (const model of models) {
        expect(byModel[model]?.arabic.length, `${clip} ${model}`).toBeGreaterThan(20);
        expect(byModel[model].arabic).toBe(tidyArabic(byModel[model].arabic));
      }
    }
  });

  it("name the exact weights of Rawi's transcripts", () => {
    expect(captions.sources[RAWI_MODEL.key]).toMatchObject({
      modelId: "parthbtw/rawi-emirati-asr",
      revision: "13b28de7bbe81c08aad6e7defa603227b963b16f",
    });
  });

  it("show the practice clip with the clip page's saved English lines", () => {
    const lines = captions.practice.arabic.split(/(?<=\.) /);
    expect(lines).toHaveLength(3);
    const seedLines = seed as Record<string, string>;
    expect(captions.practice.english).toBe(lines.map((line) => seedLines[line]).join(" "));
  });

  it("send exactly the batch file to the translation route, one clip and model a request", () => {
    const requests = batchRequests(captions, Object.keys(captions.sources));
    expect(batch.list).toEqual(requests);
    expect(batch.requests).toBe(requests.length);
    for (const request of requests) {
      expect(request.body.lines).toHaveLength(1);
      expect(request.body.lines[0].text.length).toBeLessThanOrEqual(1000);
    }
  });

  it("hold the English lines of the one batch, run once, for every clip and model", () => {
    expect(missingEnglish(captions, Object.keys(captions.sources))).toEqual([]);
    expect(captions.translation).toMatchObject({
      route: "POST https://rawi-captions.vercel.app/api/translate",
      requests: batch.requests,
    });
    expect(captions.translation?.requests).toBe(36);
    expect(captions.translation?.model).toMatch(/^\S+$/);
    expect(captions.translation?.translatedAt.startsWith("2026-12-14T")).toBe(true);
    for (const [clip, byModel] of Object.entries(captions.clips)) {
      for (const [model, caption] of Object.entries(byModel)) {
        expect(caption.english, `${clip} ${model}`).toBe(tidyEnglish(caption.english ?? ""));
        expect(caption.english, `${clip} ${model}`).not.toContain(EM_DASH);
      }
    }
  });

  it("are shown only once their English line is there", () => {
    const clip = draw.chosen[0];
    const english = captions.clips[clip][RAWI_MODEL.key].english;
    expect(captionFor(captions, clip, RAWI_MODEL.key)).toEqual({
      arabic: captions.clips[clip][RAWI_MODEL.key].arabic,
      english,
    });
    // A copy with one English line taken out: that caption is not shown.
    const without = structuredClone(captions);
    without.clips[clip][RAWI_MODEL.key].english = null;
    expect(captionFor(without, clip, RAWI_MODEL.key)).toBeNull();
    expect(missingEnglish(without, [GENERAL_MODEL.key, RAWI_MODEL.key])).toEqual([`${clip} ${RAWI_MODEL.key}`]);
    without.clips[clip][RAWI_MODEL.key].english = "";
    expect(captionFor(without, clip, RAWI_MODEL.key)).toBeNull();
    expect(captionFor(captions, "no-such-clip", RAWI_MODEL.key)).toBeNull();
  });
});

describe("the only changes made to an English line", () => {
  it("turn an em dash into a comma and curly quotes into straight ones", () => {
    expect(tidyEnglish(`I tried ${EM_DASH} and failed`)).toBe("I tried, and failed");
    expect(tidyEnglish(`${String.fromCodePoint(0x201c)}Why?${String.fromCodePoint(0x201d)} she asked`)).toBe('"Why?" she asked');
    expect(tidyEnglish(`It${String.fromCodePoint(0x2019)}s fine`)).toBe("It's fine");
  });

  it("make spaces single and close up space before punctuation", () => {
    expect(tidyEnglish("  So  it goes .  ")).toBe("So it goes.");
    expect(tidyArabic("  كلمة   كلمة ")).toBe("كلمة كلمة");
  });
});
