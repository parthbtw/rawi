// Which cards the A4 print page shows, from /cards/print?ids=a,b,c.

// Four cards fill an A4 sheet; more ids print on more sheets.
export const CARDS_PER_SHEET = 4;
export const MAX_PRINT_CARDS = 8;

const ID_SHAPE = /^[A-Za-z0-9-]{1,64}$/;

// Ids of a plausible shape, each once, at most MAX_PRINT_CARDS. The card
// lookup checks each one properly.
export function printIds(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  const ids: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!ID_SHAPE.test(id) || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length === MAX_PRINT_CARDS) break;
  }
  return ids;
}

// One card fills its sheet with copies to hand out at a stall. Several
// cards print once each, four to a sheet.
export function printSheets<T>(cards: readonly T[]): T[][] {
  const slots = cards.length === 1 ? Array.from({ length: CARDS_PER_SHEET }, () => cards[0]) : [...cards];
  const sheets: T[][] = [];
  for (let start = 0; start < slots.length; start += CARDS_PER_SHEET) {
    sheets.push(slots.slice(start, start + CARDS_PER_SHEET));
  }
  return sheets;
}
