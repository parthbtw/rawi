"use client";

import Link from "next/link";
import type { Ref } from "react";
import { Mark, type MarkHandle } from "./Mark";
import { RollingNumber } from "./RollingNumber";
import styles from "./LivePill.module.css";

type LivePillProps = {
  /** Where a tap goes: the room. */
  href: string;
  /** Visible label, such as "Majlis live". */
  label: string;
  /** Phones in the room, as the server reports them. Never an estimate. */
  phones?: number;
  /** The count as screen readers hear it, such as "4 phones" from plural(). */
  phonesLabel?: string;
  /** Drives the mark as the room's voice meter (setLoudness). */
  meterRef?: Ref<MarkHandle>;
};

/**
 * While a Majlis runs, this small pill stays at the top of every screen:
 * the mark as the room's voice meter and the number of phones in it.
 */
export function LivePill({ href, label, phones, phonesLabel, meterRef }: LivePillProps) {
  return (
    <Link href={href} className={styles.pill}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label}>{label}</span>
      <span className={styles.meter} aria-hidden="true">
        <Mark width={22} state="meter" decorative ref={meterRef} />
      </span>
      {phones !== undefined ? (
        <span className={styles.phones}>
          <RollingNumber value={phones} rollIn={false} label={phonesLabel} />
        </span>
      ) : null}
    </Link>
  );
}
