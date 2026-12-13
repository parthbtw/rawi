"use client";

import Link from "next/link";
import { Icon, RollingNumber } from "@/components/ui";
import { hrefOf } from "@/lib/app/screens";
import { usePassport } from "@/lib/passport/usePassport";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./PassportBadge.module.css";

/**
 * The Word passport icon with the number of heritage words heard on this
 * phone. New words fly here (see flyToPassport) and the number rolls.
 */
export function PassportBadge({ tone = "onDark" }: { tone?: "onDark" | "onLight" }) {
  const { t, plural } = useLanguage();
  const passport = usePassport();
  const count = passport.words.length;
  const label = plural(t.homeScreen.passportCount, count);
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
      <Link href={href} className={classes} aria-label={label} data-passport-target>
        {inner}
      </Link>
    );
  }
  return (
    <span className={classes} role="img" aria-label={label} data-passport-target>
      {inner}
    </span>
  );
}

/**
 * Sends a copy of a heard heritage word from where it was heard to the
 * passport icon. Moves with transform and opacity only; with reduced motion
 * nothing travels and the number still changes.
 */
export function flyToPassport(from: Element, text: string): void {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = document.querySelector("[data-passport-target]");
  if (!target) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (a.width === 0 || b.width === 0) return;
  const ghost = document.createElement("span");
  ghost.className = styles.ghost;
  ghost.textContent = text;
  ghost.lang = "ar";
  ghost.dir = "rtl";
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = `${a.left}px`;
  ghost.style.top = `${a.top}px`;
  document.body.appendChild(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const flight = ghost.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.35 - 40}px) scale(0.8)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.3)`, opacity: 0 },
    ],
    { duration: 700, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" },
  );
  flight.onfinish = () => ghost.remove();
  flight.oncancel = () => ghost.remove();
}
