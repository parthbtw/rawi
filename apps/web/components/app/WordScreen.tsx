"use client";

import { IconButton } from "@/components/ui";
import { termById } from "@/lib/glossary/terms";
import { useBack } from "@/lib/app/navigation";
import { useLanguage } from "@/i18n/LanguageProvider";
import { PassportBadge } from "./PassportBadge";
import { WordInfo } from "./WordInfo";
import styles from "./WordScreen.module.css";

/** One heritage word on its own page, for a link from Search or a share. */
export function WordScreen({ id }: { id: string }) {
  const { t } = useLanguage();
  const back = useBack("/home");
  const term = termById(id);
  return (
    <main className={styles.screen}>
      <div className={styles.bar}>
        <IconButton name="back" label={t.common.back} tone="onLight" className="flip-rtl" onClick={back} />
        <PassportBadge tone="onLight" />
      </div>
      {term ? <WordInfo term={term} level={1} /> : <p className={styles.missing}>{t.word.notFound}</p>}
    </main>
  );
}
