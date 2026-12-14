"use client";

import { Icon, StampPress } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { Stamp } from "@/lib/passport/groups";
import styles from "./Passport.module.css";

// Stamps press in one after another, this far apart in ms.
const STAMP_GAP = 140;

/**
 * The words heard since the visitor's last visit, pressing into the
 * passport as stamps, one after another. Tapping a stamp opens its word.
 */
export function NewStamps({ stamps, onOpen }: { stamps: Stamp[]; onOpen: (id: string) => void }) {
  const { t } = useLanguage();
  if (stamps.length === 0) {
    return null;
  }
  return (
    <section className={styles.stamps} aria-labelledby="passport-new-stamps">
      <p id="passport-new-stamps" className={styles.stampsLabel}>
        {t.passport.newStamps}
      </p>
      <ul className={styles.stampList}>
        {stamps.map(({ word, angle }, index) => (
          <li key={word.id}>
            <StampPress play angle={angle} delay={index * STAMP_GAP}>
              <button type="button" className={styles.stampTile} onClick={() => onOpen(word.id)}>
                <Icon name="word" size={20} />
                <span className={styles.stampWord} lang="ar" dir="rtl">
                  {word.term}
                </span>
              </button>
            </StampPress>
          </li>
        ))}
      </ul>
    </section>
  );
}
