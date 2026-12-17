"use client";

import { useState } from "react";
import { Backdrop, Button, Mark, SheetHost } from "@/components/ui";
import { firstReady, hrefOf } from "@/lib/app/screens";
import { useLanguage } from "@/i18n/LanguageProvider";
import { MenuSheet } from "./MenuSheet";
import styles from "./WelcomeScreen.module.css";

/**
 * The first screen: the living gradient, the logo opening, one sentence and
 * two ways in. Nothing here wakes the speech model.
 */
export function WelcomeScreen() {
  const { t } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  // Listen is the way in once it is finished; until then Home, which opens
  // the saved stories.
  const start = firstReady("listen", "home");
  const join = hrefOf("majlisJoin");
  return (
    <SheetHost>
      <main className={styles.screen}>
        <Backdrop gradient="welcome" grain="dark" grid="dark" alive />
        <header className={styles.header}>
          <button
            type="button"
            className={styles.menu}
            aria-label={t.menu.open}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <svg width="32" height="14" viewBox="0 0 32 14" aria-hidden="true" className="flip-rtl">
              <path d="M0 1H18.5M0 11H31.5" stroke="currentColor" strokeWidth="2" />
            </svg>
            {/* Seen, so the way to Home, Stories and the passport does not
                rest on the icon alone. The button's name ("Open the menu")
                holds this word, for voice control. */}
            <span className={styles.menuLabel}>{t.welcome.menu}</span>
          </button>
        </header>
        <div className={styles.logo}>
          <Mark width={148} state="enter" label={t.app.name} />
        </div>
        <div className={styles.bottom}>
          <h1 className={`type-display ${styles.headline} ${styles.rise}`}>{t.welcome.headline}</h1>
          <p className={`type-body-long ${styles.sentence} ${styles.rise}`}>{t.welcome.sentence}</p>
          <div className={`${styles.actions} ${styles.riseLate}`}>
            <Button variant="light" block href={start}>
              {t.welcome.start}
            </Button>
            {join ? (
              <Button variant="textLight" href={join}>
                {t.welcome.join}
              </Button>
            ) : null}
          </div>
        </div>
      </main>
      <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
    </SheetHost>
  );
}
