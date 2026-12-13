"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import styles from "./MiniCard.module.css";

type MiniCardProps = {
  /** Accessible name, for example "Voice card: Fatima, Liwa". */
  label: string;
  href?: string;
  selected?: boolean;
  onClick?: () => void;
};

/** A small Voice card on Home: the dark card gradient with the 14 pt mark. */
export function MiniCard({ label, href, selected = false, onClick }: MiniCardProps) {
  const classes = [styles.card, selected ? styles.selected : ""].join(" ");
  const body = (
    <span className={styles.face}>
      <Mark width={14} decorative />
    </span>
  );
  if (href) {
    return (
      <Link href={href} className={classes} aria-label={label} aria-current={selected || undefined}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} aria-label={label} aria-pressed={selected} onClick={onClick}>
      {body}
    </button>
  );
}

type AddButtonProps = {
  label: string;
  href?: string;
  onClick?: () => void;
  /** Shows the label beside the plus: the row's look before any card exists. */
  showLabel?: boolean;
};

/** The round plus button next to the small cards. */
export function AddButton({ label, href, onClick, showLabel = false }: AddButtonProps) {
  const classes = [styles.addWrap, showLabel ? styles.withLabel : ""].join(" ").trim();
  const inner = (
    <>
      <span className={styles.add} aria-hidden="true">
        <Icon name="plus" size={16} />
      </span>
      {showLabel ? <span className={styles.addLabel}>{label}</span> : null}
    </>
  );
  const name = showLabel ? undefined : label;
  if (href) {
    return (
      <Link href={href} className={classes} aria-label={name}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} aria-label={name} onClick={onClick}>
      {inner}
    </button>
  );
}

/** A row of small cards followed by the plus button. */
export function MiniCardRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className={styles.row} role="group" aria-label={label}>
      {children}
    </div>
  );
}
