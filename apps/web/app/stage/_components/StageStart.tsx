"use client";

import { EmptyState, StageGround } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./StageRoom.module.css";

/** The big screen without a room: it opens from a Majlis host page. */
export function StageStart() {
  const { t } = useLanguage();
  return (
    <StageGround>
      <main className={styles.message}>
        <h1 className="sr-only">{t.majlis.stageTitle}</h1>
        <EmptyState
          onDark
          title={t.majlis.stageTitle}
          text={t.majlis.stageNoRoom}
          action={{ label: t.majlis.backHome, href: "/" }}
        />
      </main>
    </StageGround>
  );
}
