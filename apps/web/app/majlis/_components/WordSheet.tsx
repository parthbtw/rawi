"use client";

import { useLanguage } from "@/i18n/LanguageProvider";
import { termById } from "@/lib/glossary/terms";
import { wordNote, wordTexts } from "@/lib/passport/arabic";
import styles from "./WordSheet.module.css";

/**
 * What a heritage word means, opened from a caption without leaving the
 * room. The app's own word sheet can take its place once it is shared. In
 * Arabic the meaning and link to Al Dhafra are the glossary's machine
 * translated Arabic, with a note that says so.
 */
export function WordSheet({ termId }: { termId: string }) {
  const { t, lang } = useLanguage();
  const term = termById(termId);
  if (!term) {
    return <p className={styles.missing}>{t.word.notFound}</p>;
  }
  const texts = wordTexts(term, lang);
  const note = wordNote(texts.note, t);
  const dir = texts.lang === "ar" ? "rtl" : "ltr";
  return (
    <div className={styles.sheet}>
      <p className={styles.word} lang="ar" dir="rtl">
        {term.term}
      </p>
      <p className={styles.say} lang="en" dir="ltr">
        {term.transliteration}
      </p>
      <h2 className={styles.heading}>{t.word.meaning}</h2>
      <p className={styles.text} lang={texts.lang} dir={dir}>
        {texts.meaning}
      </p>
      {texts.connection ? (
        <>
          <h2 className={styles.heading}>{t.word.alDhafra}</h2>
          <p className={styles.text} lang={texts.lang} dir={dir}>
            {texts.connection}
          </p>
        </>
      ) : null}
      {term.status !== "verified" ? <p className={styles.note}>{t.word.checking}</p> : null}
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}
