"use client";

import { LoadingState } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Loading.module.css";

/** While a Majlis page reads its address: the mark breathes. */
export function MajlisLoading({ onDark = false }: { onDark?: boolean }) {
  const { t } = useLanguage();
  return (
    <main className={[styles.screen, onDark ? styles.dark : ""].join(" ")}>
      <LoadingState label={t.common.loading} onDark={onDark} />
    </main>
  );
}
