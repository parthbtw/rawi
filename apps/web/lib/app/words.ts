import type { Lang } from "@/i18n/LanguageProvider";
import type { GlossaryTerm } from "@/lib/glossary/terms";

/**
 * A heritage word's name in the page's language: Arabic script on an Arabic
 * page, Latin letters on an English one, as Home and Search list them.
 */
export function wordName(term: Pick<GlossaryTerm, "term" | "transliteration">, lang: Lang): string {
  return lang === "ar" ? term.term : term.transliteration;
}
