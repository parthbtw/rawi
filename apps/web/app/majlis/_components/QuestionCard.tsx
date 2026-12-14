"use client";

import { Icon } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { languageDir } from "@/lib/majlis/display";
import type { PublicQuestion } from "@/lib/majlis/types";
import styles from "./QuestionCard.module.css";

/**
 * A question the host chose, among the captions: in standard Arabic, with
 * the visitor's own words under it.
 */
export function QuestionCard({ question }: { question: PublicQuestion }) {
  const { t } = useLanguage();
  return (
    <article className={styles.card} aria-label={t.majlis.question}>
      <p className={styles.label}>
        <Icon name="message" size={14} />
        <span>{t.majlis.question}</span>
      </p>
      {question.ar !== null ? (
        <>
          <p className={styles.arabic} lang="ar" dir="rtl">
            {question.ar}
          </p>
          <p className={styles.note}>{t.majlis.standardArabic}</p>
        </>
      ) : null}
      {question.lang !== "ar" || question.ar === null ? (
        <p className={styles.asked}>
          <span className={styles.note}>{t.majlis.asAsked}: </span>
          <span lang={question.lang} dir={languageDir(question.lang) === "rtl" ? "rtl" : "auto"}>
            {question.text}
          </span>
        </p>
      ) : null}
    </article>
  );
}
