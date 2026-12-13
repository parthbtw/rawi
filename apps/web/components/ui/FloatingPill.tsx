"use client";

import Link from "next/link";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import styles from "./FloatingPill.module.css";

type FloatingPillProps = {
  /** Accessible name of the navigation. */
  label: string;
  homeLabel: string;
  recordLabel: string;
  moreLabel: string;
  homeHref?: string;
  recordHref?: string;
  moreHref?: string;
  onRecord?: () => void;
  onMore?: () => void;
  current?: "home" | "more" | null;
};

/** The white pill that floats over the bottom of Home: home, the mark, more. */
export function FloatingPill({
  label,
  homeLabel,
  recordLabel,
  moreLabel,
  homeHref = "/",
  recordHref,
  moreHref,
  onRecord,
  onMore,
  current = "home",
}: FloatingPillProps) {
  const record = (
    <>
      <Mark width={22} decorative />
      <span className="sr-only">{recordLabel}</span>
    </>
  );
  return (
    <nav className={styles.pill} aria-label={label}>
      <Link
        href={homeHref}
        className={[styles.item, styles.home, current === "home" ? styles.current : ""].join(" ")}
        aria-current={current === "home" ? "page" : undefined}
        aria-label={homeLabel}
      >
        <Icon name="home" size={17} />
      </Link>
      {recordHref ? (
        <Link href={recordHref} className={[styles.item, styles.mark].join(" ")}>
          {record}
        </Link>
      ) : (
        <button type="button" className={[styles.item, styles.mark].join(" ")} onClick={onRecord}>
          {record}
        </button>
      )}
      <span className={styles.divider} aria-hidden="true" />
      {moreHref ? (
        <Link
          href={moreHref}
          className={[styles.item, styles.more, current === "more" ? styles.current : ""].join(" ")}
          aria-label={moreLabel}
        >
          <Icon name="more" size={17} />
        </Link>
      ) : (
        <button type="button" className={[styles.item, styles.more].join(" ")} aria-label={moreLabel} onClick={onMore}>
          <Icon name="more" size={17} />
        </button>
      )}
    </nav>
  );
}
