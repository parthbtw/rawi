import type { useLanguage } from "@/i18n/LanguageProvider";
import type { PublicCard } from "@/lib/voicecard/types";

type Strings = ReturnType<typeof useLanguage>["t"];

export type CardTexts = {
  name: string;
  // What a stall sells; null on a card about a person.
  offer: string | null;
  place: string | null;
};

// A card's name, what a stall sells and its place, as the screens show
// them. A person's card shows the name, a stall card the business name. An
// example card goes by the title of its clip, and the example stall card
// is a made up stall, shown in the visitor's language.
export function cardTexts(card: PublicCard, t: Strings): CardTexts {
  if (card.example && card.kind === "stall") {
    const stall = t.voiceCard.exampleStall;
    return { name: stall.name, offer: stall.offer, place: stall.place };
  }
  if (card.example) {
    const titles: Record<string, string> = t.sampleTitles;
    return { name: titles[card.id.replace(/^example-/, "")] ?? t.common.example, offer: null, place: card.place };
  }
  return { name: card.speaker_name, offer: card.kind === "stall" ? card.offer : null, place: card.place };
}
