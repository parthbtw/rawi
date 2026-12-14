"use client";

import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Icon } from "./Icon";
import styles from "./SearchField.module.css";

type SearchFieldProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "size"> & {
  /** Accessible name, usually the same as the placeholder. */
  label: string;
};

/**
 * The dark search field. Placed in a SearchRow it rests beside the header
 * icons and grows out of its field across the row while it has focus.
 */
export function SearchField({ label, className, ...rest }: SearchFieldProps) {
  return (
    <div className={[styles.field, className ?? ""].join(" ").trim()}>
      <span className={styles.bg} aria-hidden="true" />
      <span className={styles.icon} aria-hidden="true">
        <Icon name="search" size={17} />
      </span>
      <input {...rest} type="search" aria-label={label} className={styles.input} enterKeyHint="search" />
    </div>
  );
}

/** A header row: the search field with up to two icon buttons after it. */
export function SearchRow({ children, field }: { children?: ReactNode; field: ReactNode }) {
  return (
    <div className={styles.row}>
      {field}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
