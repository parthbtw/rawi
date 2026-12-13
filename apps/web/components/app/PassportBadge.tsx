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
 * links to the passport once that screen is finished.
 */
export function PassportBadge({ tone = "onDark" }: { tone?: "onDark" | "onLight" }) {
  const { t, plural } = useLanguage();
  const passport = usePassport();
  const count = passport.words.length;
  const label = plural(t.passport.counterLabel, count);
  const href = hrefOf("passport");
  const inner = (
    <>
      <Icon name="passport" size={17} />
      <span className={styles.count} aria-hidden="true">
        <RollingNumber value={count} rollIn={false} />
      </span>
    </>
  );
  const classes = [styles.badge, styles[tone]].join(" ");
  if (href) {
    return (
      <Link href={href} className={classes} aria-label={label} data-passport-target data-testid="passport-count">
        {inner}
      </Link>
    );
  }
  return (
    <span className={classes} role="img" aria-label={label} data-passport-target data-testid="passport-count">
      {inner}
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
