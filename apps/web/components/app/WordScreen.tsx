"use client";

import { EmptyState, IconButton } from "@/components/ui";
import { termById } from "@/lib/glossary/terms";
import { useBack } from "@/lib/app/navigation";
import { SCREENS } from "@/lib/app/screens";
import { useLanguage } from "@/i18n/LanguageProvider";
import { PassportBadge } from "./PassportBadge";
import { WordInfo } from "./WordInfo";
import styles from "./WordScreen.module.css";

type WordScreenProps = {
  /** The word's glossary id, or null for a link to a word that is not there. */
  id: string | null;
};

/** One heritage word on its own page, for a link from Search or a share. */
export function WordScreen({ id }: WordScreenProps) {
  const { t } = useLanguage();
  const back = useBack("/home");
  const term = id === null ? undefined : termById(id);
  return (
    <main className={styles.screen}>
      <div className={styles.bar}>
        <IconButton name="back" label={t.common.back} tone="onLight" onClick={back} />
        <PassportBadge tone="onLight" />
      </div>
      {term ? (
        <WordInfo term={term} level={1} />
      ) : (
        <>
          {/* The screen's name for screen readers, as on a missing Voice card. */}
          <h1 className="sr-only">{t.word.info}</h1>
          <EmptyState title={t.word.notFound} action={{ label: t.nav.home, href: SCREENS.home.href }} />
        </>
      )}
    </main>
  );
}
