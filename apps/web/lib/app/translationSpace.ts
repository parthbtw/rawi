// While a caption waits for its English line, the player keeps room for it,
// so the captions below do not jump when the line arrives. An English line
// runs about a fifth longer than its Arabic caption, and about 40 letters
// fit on one line of a phone 390 points wide.
const ENGLISH_PER_ARABIC = 1.2;
const LETTERS_PER_LINE = 40;
const MOST_LINES = 4;

/** About how many lines the English line for this caption will take. */
export function expectedEnglishLines(arabic: string): number {
  const letters = arabic.trim().length * ENGLISH_PER_ARABIC;
  return Math.min(MOST_LINES, Math.max(1, Math.ceil(letters / LETTERS_PER_LINE)));
}
