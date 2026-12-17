"use client";

import { useSyncExternalStore } from "react";
import { type InfoRow, InfoRows } from "@/components/ui";
import type { GlossaryTerm } from "@/lib/glossary/terms";
import { wordNote, wordTexts } from "@/lib/passport/arabic";
import { getPassport, getServerPassport, subscribe } from "@/lib/passport/store";
import { formatMonths, visitFor } from "@/lib/passport/visit";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./WordInfo.module.css";

/** The host name of a link, shown as the source of a word. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function useHeard(id: string): boolean {
  const passport = useSyncExternalStore(subscribe, getPassport, getServerPassport);
  return passport.words.some((word) => word.id === id);
}

type WordInfoProps = {
  term: GlossaryTerm;
  /** Heading level of the word; a sheet uses h2, the word page h1. */
  level?: 1 | 2;
};

/**
 * Everything about one heritage word: the word in large Arabic, how to say
 * it, its meaning, its link to Al Dhafra, the place and the time of year to
 * come back, and its source. Every sentence comes from packages/glossary.
 * In Arabic the meaning and the link to Al Dhafra are machine translations
 * of the glossary's English, and a note under them says so.
 */
export function WordInfo({ term, level = 2 }: WordInfoProps) {
  const { t, lang } = useLanguage();
  const heard = useHeard(term.id);
  const visit = visitFor(term.id);
  const event = visit?.events[0];
  const place = visit?.place;
  const Heading = level === 1 ? "h1" : "h2";
  const categories: Record<string, string> = t.categories;
  const texts = wordTexts(term, lang);
  const note = wordNote(texts.note, t);

  const rows: InfoRow[] = [
    { label: t.word.howToSay, value: term.transliteration, valueLang: "en", copy: true },
    { label: t.word.meaning, value: texts.meaning, valueLang: texts.lang },
    { label: t.word.alDhafra, value: texts.connection, valueLang: texts.lang },
  ];
  if (place) rows.push({ label: t.word.place, value: lang === "ar" ? place.nameAr : place.name });
  if (event) {
    const months = formatMonths(event.months, lang === "ar" ? "ar-AE" : "en-AE");
    const name = lang === "ar" ? event.nameAr : event.name;
    const link = lang === "ar" && event.linkAr ? event.linkAr : event.link;
    rows.push({ label: t.word.timeOfYear, value: `${months}: ${name}`, href: link });
  } else {
    rows.push({ label: t.word.timeOfYear, value: t.word.noTime });
  }
  rows.push({ label: t.word.source, value: hostOf(term.source_url), valueLang: "en", href: term.source_url });
  rows.push({ label: t.word.passport, value: heard ? t.word.heard : t.word.notHeard });

  return (
    <article className={styles.word} aria-label={term.transliteration} data-testid="term-card" data-term={term.id}>
      <header className={styles.head}>
        <Heading className={styles.arabic} lang="ar" dir="rtl">
          {term.term}
        </Heading>
        <p className={styles.say} lang="en" dir="ltr">
          {term.transliteration}
        </p>
        <p className={styles.category}>{categories[term.category] ?? term.category}</p>
      </header>
      <InfoRows title={t.word.info} rows={rows} />
      {term.status !== "verified" ? <p className={styles.note}>{t.word.checking}</p> : null}
      {note ? <p className={styles.note}>{note}</p> : null}
    </article>
  );
}
