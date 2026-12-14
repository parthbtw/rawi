"use client";

import { Backdrop, Button, Mark } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Welcome.module.css";

/**
 * Welcome, assembled from the design system at phone size. The app thread
 * builds the real route from this specimen.
 */
export function WelcomeSpecimen() {
  const { t } = useLanguage();
  return (
    <main className={styles.screen}>
      <Backdrop gradient="welcome" grain="dark" grid="dark" alive />
      <header className={styles.header}>
        <button type="button" className={styles.menu} aria-label={t.welcome.menu}>
          <svg width="32" height="14" viewBox="0 0 32 14" aria-hidden="true" className="flip-rtl">
            <path d="M0 1H18.5M0 11H31.5" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      </header>
      <div className={styles.logo}>
        <Mark width={148} state="enter" label={t.app.name} />
      </div>
      <div className={styles.bottom}>
        <h1 className={`type-display ${styles.headline} ${styles.rise}`}>{t.welcome.headline}</h1>
        <p className={`type-body-long ${styles.sentence} ${styles.rise}`}>{t.welcome.sentence}</p>
        <div className={`${styles.actions} ${styles.riseLate}`}>
          <Button variant="light" block href="/listen">
            {t.welcome.start}
          </Button>
          <Button variant="textLight" href="/gallery/home#join">
            {t.welcome.join}
          </Button>
        </div>
      </div>
    </main>
  );
}
