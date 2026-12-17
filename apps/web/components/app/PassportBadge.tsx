"use client";

import Link from "next/link";
import { flyTo, Icon, RollingNumber } from "@/components/ui";
import { hrefOf } from "@/lib/app/screens";
import { usePassport } from "@/lib/passport/usePassport";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./PassportBadge.module.css";

/**
 * The Word passport icon with the number of heritage words heard on this
 * phone. New words fly here (see flyToPassport) and the number rolls. It
 * links to the passport once that screen is finished. With `named`, as on
 * Home, the word "Passport" shows under the icon and the number too.
 */
export function PassportBadge({ tone = "onDark", named = false }: { tone?: "onDark" | "onLight"; named?: boolean }) {
  const { t, plural } = useLanguage();
  const passport = usePassport();
  const count = passport.words.length;
  const label = plural(t.passport.counterLabel, count);
  const href = hrefOf("passport");
  const classes = [styles.badge, styles[tone], named ? styles.named : ""].join(" ").trim();
  // Part of the link, so a tap on it counts and its word is in the link's
  // name ("Word passport, 1 word Passport") for voice control.
  const name = named ? <span className={styles.name}>{t.home.passportTile}</span> : null;
  if (href) {
    // The link takes its name from what it holds: the number reads as the
    // label ("Word passport, 1 word"), so the name and the number shown
    // never disagree for a screen reader or for voice control.
    return (
      <Link href={href} className={classes} data-passport-target data-testid="passport-count">
        <Icon name="passport" size={17} />
        <span className={styles.count}>
          <RollingNumber value={count} rollIn={false} label={label} />
        </span>
        {name}
      </Link>
    );
  }
  return (
    <span className={classes} role="img" aria-label={label} data-passport-target data-testid="passport-count">
      <Icon name="passport" size={17} />
      <span className={styles.count} aria-hidden="true">
        <RollingNumber value={count} rollIn={false} />
      </span>
      {name}
    </span>
  );
}

/**
 * Sends a copy of a heard heritage word to the passport icon on screen, if
 * there is one. With reduced motion nothing travels; the number still rolls.
 */
export function flyToPassport(from: HTMLElement): void {
  if (typeof document === "undefined") return;
  const target = document.querySelector<HTMLElement>("[data-passport-target]");
  if (!target) return;
  void flyTo(from, target);
}
