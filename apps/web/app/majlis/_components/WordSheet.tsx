"use client";

import { useLanguage } from "@/i18n/LanguageProvider";
import { termById } from "@/lib/glossary/terms";
import styles from "./WordSheet.module.css";

/**
 * What a heritage word means, opened from a caption without leaving the
 * room. The app's own word sheet can take its place once it is shared.
 */
export function WordSheet({ termId }: { termId: string }) {
  const { t, lang } = useLanguage();
  const term = termById(termId);
  if (!term) {
    return <p className={styles.missing}>{t.word.notFound}</p>;
  }
  return (
    <div className={styles.sheet}>
      <p className={styles.word} lang="ar" dir="rtl">
        {term.term}
      </p>
      <p className={styles.say} lang="en" dir="ltr">
        {term.transliteration}
      </p>
      <h2 className={styles.heading}>{t.word.meaning}</h2>
      <p className={styles.text} lang="en" dir="ltr">
        {term.explanation_en}
      </p>
      {term.al_dhafra_connection ? (
        <>
          <h2 className={styles.heading}>{t.word.alDhafra}</h2>
          <p className={styles.text} lang="en" dir="ltr">
            {term.al_dhafra_connection}
          </p>
        </>
      ) : null}
      {term.status !== "verified" ? <p className={styles.note}>{t.word.checking}</p> : null}
      {lang === "ar" ? <p className={styles.note}>{t.word.englishOnly}</p> : null}
    </div>
  );
}
