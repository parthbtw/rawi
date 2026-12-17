"use client";

import { useMemo } from "react";
import { Mark, QrCode } from "@/components/ui";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import { spacedCode } from "@/lib/majlis/poster";
import { makeQrCode } from "@/lib/voicecard/qr";
import styles from "./Poster.module.css";
import { WithAddress } from "./WithAddress";

type Props = {
  /** The title the host typed, tidied by posterTitle(). Empty for none. */
  title: string;
  /** The room's 6 digit code. */
  code: string;
  /** The full join address the QR code holds. */
  url: string;
  /** The join address as people type it, without https://. */
  address: string;
  /** When the code stops working, written in each language. */
  until: { en: string; ar: string };
  /** The accessible name of the sheet. */
  label: string;
};

/**
 * The poster itself: one A4 sheet with English and Arabic together,
 * whatever the app's language, as visitors of any language read it. Black
 * on white, so it prints the same in black and white. Sizes are in paper
 * millimetres (--mm, see Poster.module.css).
 */
export function PosterSheet({ title, code, url, address, until, label }: Props) {
  const qr = useMemo(() => makeQrCode(url, "M"), [url]);
  return (
    // Left to right as a whole, so the sheet is the same from a phone in
    // either language; each line carries its own direction.
    <section className={styles.sheet} aria-label={label} dir="ltr">
      {title !== "" ? (
        <p className={styles.sheetTitle} dir="auto">
          {title}
        </p>
      ) : null}
      <div className={styles.sheetBody}>
        <div className={styles.scanLines}>
          <p className={styles.scanLine} lang="en" dir="ltr">
            {en.majlis.posterScan}
          </p>
          <p className={styles.scanLine} lang="ar" dir="rtl">
            {ar.majlis.posterScan}
          </p>
        </div>
        <div className={styles.sheetQr}>
          <QrCode code={qr} label={url} width={320} />
        </div>
        <div className={styles.codeLines}>
          <p className={styles.codeLabel}>
            <span lang="en">{en.majlis.code}</span>
            <span lang="ar" dir="rtl">
              {ar.majlis.code}
            </span>
          </p>
          <p className={styles.sheetCode} dir="ltr">
            {spacedCode(code)}
          </p>
          <p className={styles.small} lang="en" dir="ltr">
            <WithAddress text={en.majlis.goTo} address={address} />
          </p>
          <p className={styles.small} lang="ar" dir="rtl">
            <WithAddress text={ar.majlis.goTo} address={address} />
          </p>
        </div>
        <div className={styles.howLines}>
          <p className={styles.small} lang="en" dir="ltr">
            {en.majlis.posterHow}
          </p>
          <p className={styles.small} lang="ar" dir="rtl">
            {ar.majlis.posterHow}
          </p>
        </div>
      </div>
      <footer className={styles.sheetFoot}>
        <p className={styles.brand}>
          <span className={styles.brandMark}>
            <Mark width={64} decorative />
          </span>
          <span lang="en">{en.app.name}</span>
          <span lang="ar" dir="rtl">
            {ar.app.name}
          </span>
        </p>
        <p className={styles.fine} lang="en" dir="ltr">
          {en.majlis.posterUntil.replace("{time}", until.en)}
        </p>
        <p className={styles.fine} lang="ar" dir="rtl">
          {ar.majlis.posterUntil.replace("{time}", until.ar)}
        </p>
      </footer>
    </section>
  );
}
