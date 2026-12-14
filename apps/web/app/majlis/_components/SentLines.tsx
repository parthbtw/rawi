"use client";

import { Banner, CaptionLine, CaptionList, EmptyState } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { lineMarks } from "@/lib/majlis/display";
import type { SenderState } from "@/lib/majlis/hostSender";
import { ARABIC_ONLY } from "@/lib/majlis/languages";
import type { MajlisLine } from "@/lib/majlis/types";
import styles from "./Host.module.css";

type Props = {
  lines: readonly MajlisLine[];
  sender: SenderState | null;
  // The language shown under each line: the big screen's, else English.
  lang: string;
};

/** What went to the room, with the translation the phones got. */
export function SentLines({ lines, sender, lang }: Props) {
  const { t, plural } = useLanguage();
  const shownLang = lang === ARABIC_ONLY ? "en" : lang;
  const reason = sender?.last?.reason ?? null;
  return (
    <section className={styles.card} aria-labelledby="majlis-sent">
      <h2 id="majlis-sent" className={styles.cardTitle}>
        {t.majlis.sentTitle}
      </h2>
      {sender !== null && sender.waiting > 0 ? (
        <p className={styles.hint} role="status">
          {plural(t.majlis.waitingLines, sender.waiting)}
        </p>
      ) : null}
      {sender?.retrying ? <Banner tone="offline">{t.majlis.retrying}</Banner> : null}
      {sender?.stopped ? <Banner tone="error">{t.majlis.sendStopped}</Banner> : null}
      {reason === "budget" ? (
        <Banner tone="info">{t.majlis.arabicOnlyBudget}</Banner>
      ) : reason === "unavailable" ? (
        <Banner tone="info">{t.majlis.arabicOnlyUnavailable}</Banner>
      ) : reason === "failed" ? (
        <Banner tone="info">{t.majlis.someNotTranslated}</Banner>
      ) : null}
      {lines.length === 0 ? (
        <EmptyState title={t.majlis.nothingSent} />
      ) : (
        <CaptionList label={t.majlis.sentTitle} className={styles.sentList}>
          {lines.map((line) => (
            <div key={line.seq} className={styles.sentItem}>
              <CaptionLine
                text={line.ar}
                final
                translation={line.tr[shownLang]}
                translationLang={shownLang}
                translationState={line.tr[shownLang] ? "ready" : "failed"}
                marks={lineMarks(line.ar)}
                animate={false}
                size="phone"
                tone="light"
              />
            </div>
          ))}
        </CaptionList>
      )}
    </section>
  );
}
