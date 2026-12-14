"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./ActionTile.module.css";

type ActionTileProps = {
  icon: IconName;
  label: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
};

/** A pale tile with a black icon square and a label in capitals. */
export function ActionTile({ icon, label, href, onClick, disabled = false }: ActionTileProps) {
  const inner = (
    <>
      <span className={styles.iconBox} aria-hidden="true">
        <Icon name={icon} size={13} weight={2.2} />
      </span>
      <span className={styles.label}>{label}</span>
    </>
  );
  if (href && !disabled) {
    return (
      <Link href={href} className={styles.tile}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className={styles.tile} onClick={onClick} disabled={disabled}>
      {inner}
    </button>
  );
}

/** Tiles in one row that runs off the edge and scrolls sideways. */
export function TileRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <nav className={styles.row} aria-label={label}>
      {children}
    </nav>
  );
}
