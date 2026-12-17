import { describe, expect, it } from "vitest";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import {
  EXAMPLE_CARD_IDS,
  exampleAudioFile,
  exampleCaptionsFromScript,
  exampleCard,
  exampleCards,
  isExampleCardId,
} from "@/lib/voicecard/examples";
import data from "@/lib/voicecard/examples.json";
import { isWovenPattern } from "@/lib/voicecard/pattern";
import stories from "@/lib/stories/saved.json";
import seed from "@/lib/translate/seed.json";

// The cards whose captions the live speech service wrote, and the cards
// whose captions are the script their computer voice read.
const byModel = data.cards.filter((card) => card.captions === "model");
const byScript = data.cards.filter((card) => card.captions === "script");

describe("example cards", () => {
  it("are labelled as examples made with computer voices", () => {
    expect(EXAMPLE_CARD_IDS.length).toBeGreaterThan(0);
    expect(byModel.length + byScript.length).toBe(data.cards.length);
    for (const card of exampleCards("https://samples.test/web")) {
      expect(card.example).toBe(true);
      expect(card.voice).toMatch(/computer voice/i);
      if (card.kind !== "stall") expect(card.speaker_name).toBe("Example");
      expect(card.published_at).toBeNull();
      expect(card.whatsapp).toBeNull();
      expect(card.id.startsWith("example-")).toBe(true);
      expect(isWovenPattern(card.pattern)).toBe(true);
      expect(card.lines.length).toBeGreaterThan(0);
      for (const line of card.lines) {
        expect(line.edited).toBe(false);
        expect(line.translations.en).toBeTruthy();
        expect(line.end).toBeGreaterThan(line.start);
        expect(line.end).toBeLessThanOrEqual(card.duration);
      }
    }
  });

  it("say when their captions were saved and which model wrote them, or that no model did", () => {
    for (const card of byModel) {
      expect(card.captions_saved_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(card.model_id).not.toBe("");
      expect(card.model_id).not.toBe("script");
      expect(exampleCaptionsFromScript(card.id)).toBe(false);
    }
    for (const card of byScript) {
      expect(card.captions_saved_on).toBeNull();
      expect(card.model_id).toBe("script");
      expect(exampleCaptionsFromScript(card.id)).toBe(true);
    }
  });

  it("show the fine-tuned model's saved captions, the same as the story of their file", () => {
    for (const card of byModel) {
      const story = stories.stories.find((saved) => `${saved.id}.wav` === card.file);
      expect(story, `a saved story for ${card.file}`).toBeDefined();
      if (story === undefined) continue;
      expect(card.model_id).toBe(story.captions.model_id);
      expect(card.captions_saved_on).toBe(story.captions.written_on);
      expect(card.duration).toBe(story.duration);
      expect(card.lines.map(({ id, start, end, text_ar }) => ({ id, start, end, text: text_ar }))).toEqual(
        story.segments.map(({ id, start, end, text }) => ({ id, start, end, text })),
      );
    }
  });

  it("use the English lines stored for the clip mode samples", () => {
    const stored = seed as Record<string, string>;
    for (const card of byModel) {
      for (const line of card.lines) expect(line.text_en).toBe(stored[line.text_ar]);
    }
  });

  it("include a made up stall with a computer voice, whose captions are the script it read", () => {
    const card = exampleCard("example-stall-dates", "https://samples.test/web");
    expect(card).not.toBeNull();
    if (card === null) return;
    expect(card.kind).toBe("stall");
    expect(card.example).toBe(true);
    expect(card.voice).toMatch(/Chatterbox/);
    expect(card.voice).toMatch(/MIT licence/);
    expect(card.audio_url).toBe("https://samples.test/web/stall-dates.wav");
    // The made up stall, in English here and in the interface text in both languages.
    expect({ name: card.speaker_name, offer: card.offer, place: card.place }).toEqual(en.voiceCard.exampleStall);
    expect(Object.keys(ar.voiceCard.exampleStall)).toEqual(Object.keys(en.voiceCard.exampleStall));
    expect(en.voiceCard.exampleStallNotice).toBe("Example stall card. Not a real business. Computer voice.");
    // Lines in order, inside the recording, each with English written by hand.
    let end = 0;
    for (const line of card.lines) {
      expect(line.start).toBeGreaterThanOrEqual(end);
      end = line.end;
      expect(line.translations.en).toMatch(/^[A-Z][^\u2014]*\.$/);
    }
    expect(end).toBeLessThanOrEqual(card.duration);
    // The script names the place and what the stall sells, so its heritage
    // words are underlined like any card's.
    expect(card.terms).toEqual(["liwa", "khalas", "khenaizi", "dibs"]);
  });

  it("find the heritage terms in the heritage example", () => {
    const card = exampleCard("example-heritage-2", null);
    expect(card?.terms).toEqual(["bisht", "saloona", "kanaad"]);
    expect(card?.lines.map((line) => line.terms)).toEqual([["bisht"], ["saloona"], ["kanaad"]]);
  });

  it("play audio from the sample store, or through the card route without one", () => {
    expect(exampleCard("example-heritage-2", "https://samples.test/web/")?.audio_url).toBe(
      "https://samples.test/web/heritage-2.wav",
    );
    expect(exampleCard("example-heritage-2", null)?.audio_url).toBe(
      "/api/cards/example-heritage-2/audio",
    );
    expect(exampleAudioFile("example-heritage-2")).toBe("heritage-2.wav");
  });

  it("are told apart from other ids", () => {
    expect(isExampleCardId("example-heritage-2")).toBe(true);
    expect(isExampleCardId("example-nothing")).toBe(false);
    expect(exampleCard("example-nothing", null)).toBeNull();
    expect(exampleAudioFile("example-nothing")).toBeNull();
  });
});
