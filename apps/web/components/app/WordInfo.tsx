"use client";

import { useSyncExternalStore } from "react";
import type { GlossaryTerm } from "@/lib/glossary/terms";
import { getPassport, getServerPassport, subscribe } from "@/lib/passport/store";
import { formatMonths, visitFor } from "@/lib/passport/visit";
import { useLanguage } from "@/i18n/LanguageProvider";
import { InfoList, InfoRow } from "./InfoRow";
import styles from "./WordInfo.module.css";

function hostOf(url: string): string {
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
 * come back, and its source. Every sentence comes from packages/glossary;
 * nothing is written by a model.
 */
export function WordInfo({ term, level = 2 }: WordInfoProps) {
  const { t, lang } = useLanguage();
  const heard = useHeard(term.id);
  const visit = visitFor(term.id);
  const event = visit?.events[0];
  const place = visit?.place;
  const Heading = level === 1 ? "h1" : "h2";
  const categories: Record<string, string> = t.categories;
  const months = event ? formatMonths(event.months, lang === "ar" ? "ar-AE" : "en-AE") : null;
  const eventName = event ? (lang === "ar" ? event.nameAr : event.name) : null;
  const eventLink = event ? (lang === "ar" && event.linkAr ? event.linkAr : event.link) : null;

  return (
    <article className={styles.word} aria-label={term.transliteration}>
      <header className={styles.head}>
        <Heading className={styles.arabic} lang="ar" dir="rtl">
          {term.term}
        </Heading>
        <p className={styles.say} lang="en" dir="ltr">
          {term.transliteration}
        </p>
        <p className={styles.category}>{categories[term.category] ?? term.category}</p>
      </header>
      <h3 className={styles.infoTitle}>{t.word.info}</h3>
      <InfoList>
        <InfoRow
          label={t.word.howToSay}
          copyText={term.transliteration}
          copyLabel={t.word.copy}
          copiedLabel={t.common.copied}
          valueLang="en"
          valueDir="ltr"
        >
          {term.transliteration}
        </InfoRow>
        <InfoRow label={t.word.meaning} valueLang="en" valueDir="ltr" valueTestId="term-explanation">
          {term.explanation_en}
        </InfoRow>
        <InfoRow label={t.word.alDhafra} valueLang="en" valueDir="ltr">
          {term.al_dhafra_connection}
        </InfoRow>
        {place ? (
          <InfoRow label={t.word.place} valueLang={lang}>
            {lang === "ar" ? place.nameAr : place.name}
          </InfoRow>
        ) : null}
        <InfoRow label={t.word.timeOfYear}>
          {event && eventLink ? (
            <>
              <span className={styles.months}>{months}</span>{" "}
              <a href={eventLink} target="_blank" rel="noreferrer noopener" className={styles.event}>
                {eventName}
              </a>
            </>
          ) : (
            <span className={styles.none}>{t.word.noTime}</span>
          )}
        </InfoRow>
        <InfoRow label={t.word.source}>
          <a
            href={term.source_url}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={t.word.sourceOf.replace("{publisher}", hostOf(term.source_url))}
            dir="ltr"
          >
            {hostOf(term.source_url)}
          </a>
        </InfoRow>
        <InfoRow label={t.word.passport}>
          <span className={heard ? styles.heard : styles.none}>{heard ? t.word.heard : t.word.notHeard}</span>
        </InfoRow>
      </InfoList>
      {term.status !== "verified" ? <p className={styles.note}>{t.word.checking}</p> : null}
      {lang === "ar" ? <p className={styles.note}>{t.word.englishOnly}</p> : null}
    </article>
  );
}
