"use client";

import { Button, IconButton, Mark } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./MajlisHome.module.css";

/**
 * /majlis: join a room with a code, or start one as its host. Home's Majlis
 * tile opens it, so its back arrow goes to Home.
 */
export function MajlisHome() {
  const { t } = useLanguage();
  return (
    <main className={styles.screen}>
      <header className={styles.top}>
        <IconButton name="back" label={t.common.back} href="/home" />
      </header>
      <div className={styles.body}>
        <Mark width={96} state="open" decorative />
        <h1 className={styles.title}>{t.majlis.name}</h1>
        <p className={styles.intro}>{t.majlis.intro}</p>
      </div>
      <div className={styles.actions}>
        <Button variant="dark" block icon="keypad" href="/majlis/join">
          {t.majlis.join}
        </Button>
        <Button variant="textDark" block icon="mic" href="/majlis/new">
          {t.majlis.start}
        </Button>
      </div>
    </main>
  );
}
