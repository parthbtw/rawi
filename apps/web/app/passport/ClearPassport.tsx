"use client";

import { useState } from "react";
import { Button, DragSheet } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { clearPassport } from "@/lib/passport/store";
import styles from "./Passport.module.css";

/**
 * Empties the passport on this phone, after the visitor confirms. The sheet
 * stays mounted when the button goes, so it can finish closing.
 */
export function ClearPassport({ show }: { show: boolean }) {
  const { t } = useLanguage();
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  const empty = () => {
    setAsking(false);
    clearPassport();
  };
  return (
    <>
      {show ? (
        <Button variant="textDark" icon="trash" onClick={() => setAsking(true)}>
          {t.passport.clear.button}
        </Button>
      ) : null}
      <DragSheet open={asking} onClose={close} label={t.passport.clear.button}>
        <div className={styles.confirmBody}>
          <p className={styles.confirmText}>{t.passport.clear.confirm}</p>
          <div className={styles.confirmActions}>
            <Button variant="dark" block onClick={close}>
              {t.passport.clear.no}
            </Button>
            <Button variant="textDark" block onClick={empty}>
              {t.passport.clear.yes}
            </Button>
          </div>
        </div>
      </DragSheet>
    </>
  );
}
