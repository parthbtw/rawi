import { isTranslationLanguage } from "@/lib/majlis/languages";
import type { MajlisLine, PublicQuestion } from "@/lib/majlis/types";

// The big screen behind the speaker: a 1920 by 1080 picture, scaled to fit
// whatever screen or projector shows it.

export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;
// Lines the big screen loads when it opens; earlier ones never show.
export const STAGE_BACKLOG = 12;
// Lines drawn at once. The panel shows the newest that fit.
export const STAGE_LINES = 4;
// How long a question the host chose stays on the big screen.
export const STAGE_QUESTION_MS = 30_000;

// How much the 1920 by 1080 picture is scaled to fit a window.
export function stageScale(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 1;
  return Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT);
}

// The language under the Arabic, from the big screen's address: a reading
// language, "ar" for Arabic only, or English when the address names none.
export function stageLanguage(value: string | string[] | undefined): string {
  const lang = Array.isArray(value) ? value[0] : value;
  if (lang === "ar") return "ar";
  return typeof lang === "string" && isTranslationLanguage(lang) ? lang : "en";
}

// The seq a big screen loads lines after, so it gets about the last
// STAGE_BACKLOG lines of a long room.
export function backlogAfter(lineCount: number): number {
  return Math.max(-1, lineCount - STAGE_BACKLOG - 1);
}

// Reading languages in use, in the order they first appeared: the room's
// own list when the screen opened, then any language a later line was
// translated into. A language stays once shown.
export function languagesShown(roomLangs: readonly string[], lines: readonly MajlisLine[]): string[] {
  const shown: string[] = [];
  const add = (code: string) => {
    if (isTranslationLanguage(code) && !shown.includes(code)) shown.push(code);
  };
  roomLangs.forEach(add);
  for (const line of lines) Object.keys(line.tr).forEach(add);
  return shown;
}

// The question to show: the newest one the host chose after the screen
// opened, or null.
export function newestQuestion(
  questions: readonly PublicQuestion[],
  seen: ReadonlySet<string>,
): PublicQuestion | null {
  const fresh = questions.filter((question) => !seen.has(question.id));
  return fresh.at(-1) ?? null;
}
