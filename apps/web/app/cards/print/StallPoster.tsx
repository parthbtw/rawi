"use client";

import { useMemo } from "react";
import { Mark, QrCode } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import { fill, scriptLang } from "@/lib/voicecard/format";
import { makeQrCode } from "@/lib/voicecard/qr";
import type { PublicCard } from "@/lib/voicecard/types";
import { cardUrl } from "@/lib/voicecard/view";
import { cardTexts } from "../../card/_parts/cardTexts";
import styles from "./StallPoster.module.css";

// Longer names and offers get smaller type, so the longest the card allows
// still leaves room for a big QR code. Counted in characters as people see
// them (code points).
const LONG_NAME = 25;
const LONGER_NAME = 41;
const LONG_OFFER = 41;

function sizeFor(text: string, long: number, longer: number): "large" | "medium" | "small" {
  const length = [...text].length;
  if (length >= longer) return "small";
  return length >= long ? "medium" : "large";
}

/**
 * A stall card's poster: one upright A4 sheet with the business name large,
 * what it sells, the place, the QR code to the card, one line asking people
 * to scan it in English and in Arabic, and the Rawi mark. The QR code holds
 * the card's address without a language, so the card opens in the language
 * of the phone that scans it. Black on white, so it prints the same in
 * black and white. Sizes are in paper millimetres (--mm, see the styles).
 * The example stall card's poster says, in both languages, that it is an
 * example and not a real business.
 */
export function StallPoster({ card, origin }: { card: PublicCard; origin: string }) {
  const { t } = useLanguage();
  const url = cardUrl(origin, card.id);
  const code = useMemo(() => makeQrCode(url), [url]);
  const { name, offer, place } = cardTexts(card, t);
  return (
    // Left to right as a whole, so the sheet is the same from a phone in
    // either language; each line carries its own direction.
    <section className={styles.poster} aria-label={fill(t.voiceCard.stallHeading, { name })} dir="ltr">
      <header className={styles.who}>
        <p
          className={styles.name}
          data-size={sizeFor(name, LONG_NAME, LONGER_NAME)}
          lang={scriptLang(name)}
          dir="auto"
        >
          {name}
        </p>
        {offer ? (
          <p
            className={styles.offer}
            data-size={sizeFor(offer, LONG_OFFER, LONG_OFFER)}
            lang={scriptLang(offer)}
            dir="auto"
          >
            {offer}
          </p>
        ) : null}
        {place ? (
          <p className={styles.place} lang={scriptLang(place)} dir="auto">
            {place}
          </p>
        ) : null}
      </header>
      <div className={styles.body}>
        <div className={styles.qr}>
          {/* The white paper around the code adds to its quiet zone. */}
          <QrCode code={code} label={t.voiceCard.posterScan} width={320} quiet={2} />
        </div>
        <div className={styles.scanLines}>
          <p className={styles.scan} lang="en" dir="ltr">
            {en.voiceCard.posterScan}
          </p>
          <p className={styles.scan} lang="ar" dir="rtl">
            {ar.voiceCard.posterScan}
          </p>
        </div>
      </div>
      {card.example ? (
        <div className={styles.example}>
          <p lang="en" dir="ltr">
            {en.voiceCard.exampleStallNotice}
          </p>
          <p lang="ar" dir="rtl">
            {ar.voiceCard.exampleStallNotice}
          </p>
        </div>
      ) : null}
      <footer className={styles.foot}>
        <p className={styles.brand}>
          <span className={styles.brandMark}>
            <Mark width={64} decorative />
          </span>
          <span lang="en">{en.app.name}</span>
          <span lang="ar" dir="rtl">
            {ar.app.name}
          </span>
        </p>
      </footer>
    </section>
  );
}
