"use client";

import { useState } from "react";
import { Button, EmptyState } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { languageDir, nativeName } from "@/lib/majlis/display";
import type { MajlisQuestion } from "@/lib/majlis/types";
import styles from "./Host.module.css";

type Props = {
  questions: readonly MajlisQuestion[];
  decide: (questionId: string, decision: "approved" | "rejected") => Promise<boolean>;
};

/**
 * Visitors' questions, newest waiting ones first. A question the host
 * shows goes to every phone and the big screen in standard Arabic.
 */
export function HostQuestions({ questions, decide }: Props) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState<string | null>(null);
  const pending = questions.filter((question) => question.status === "pending");
  const decided = questions.filter((question) => question.status !== "pending");
  const ordered = [...pending, ...decided];

  const choose = async (id: string, decision: "approved" | "rejected") => {
    setBusy(id);
    await decide(id, decision);
    setBusy(null);
  };

  return (
    <section className={styles.card} aria-labelledby="majlis-questions">
      <h2 id="majlis-questions" className={styles.cardTitle}>
        {t.majlis.questions}
        {pending.length > 0 ? <span className={styles.count}>{pending.length}</span> : null}
      </h2>
      {ordered.length === 0 ? (
        <EmptyState title={t.majlis.noQuestions} />
      ) : (
        <ul className={styles.questions}>
          {ordered.map((question) => (
            <li key={question.id} className={styles.question} data-status={question.status}>
              <p className={styles.questionText} lang={question.lang} dir={languageDir(question.lang) === "rtl" ? "rtl" : "auto"}>
                {question.text}
              </p>
              <p className={styles.hint}>{nativeName(question.lang)}</p>
              {question.ar !== null ? (
                <p className={styles.questionArabic} lang="ar" dir="rtl">
                  {question.ar}
                </p>
              ) : (
                <p className={styles.hint}>{t.majlis.noArabic}</p>
              )}
              {question.status === "pending" ? (
                <div className={styles.panelActions}>
                  <Button
                    variant="dark"
                    icon="check"
                    loading={busy === question.id}
                    disabled={question.ar === null}
                    onClick={() => void choose(question.id, "approved")}
                  >
                    {t.majlis.showQuestion}
                  </Button>
                  <Button
                    variant="textDark"
                    icon="close"
                    disabled={busy === question.id}
                    onClick={() => void choose(question.id, "rejected")}
                  >
                    {t.majlis.dismissQuestion}
                  </Button>
                </div>
              ) : (
                <p className={styles.decided}>{question.status === "approved" ? t.majlis.shown : t.majlis.dismissed}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
