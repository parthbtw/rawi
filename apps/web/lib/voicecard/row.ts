import type { OwnedCard } from "@/lib/voicecard/owned";

// The cards the card page lays out side by side. A card made on this phone
// opens among the cards made on this phone, newest first, so its owner can
// drag between them; any other card stands alone.
export function cardRowIds(openId: string, owned: readonly OwnedCard[]): string[] {
  return owned.some((card) => card.id === openId) ? owned.map((card) => card.id) : [openId];
}
