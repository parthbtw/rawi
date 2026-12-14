import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./ListRow.module.css";

type ListRowProps = {
  icon: IconName;
  title: string;
  subtitle?: string;
  /** Right column, top: a length or a value. */
  meta?: string;
  /** Right column, under meta: the heritage word count, in green. */
  detail?: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Language of the title when it differs from the page, such as "ar". */
  titleLang?: string;
  /** Language of the meta text, when it differs from the page. */
  metaLang?: string;
};

/** A list row: icon tile, title and subtitle, a value on the right. */
export function ListRow({
  icon,
  title,
  subtitle,
  meta,
  detail,
  href,
  onClick,
  disabled,
  titleLang,
  metaLang,
}: ListRowProps) {
  const inner = (
    <>
      <span className={styles.iconTile} aria-hidden="true">
        <Icon name={icon} size={16} />
      </span>
      <span className={styles.text}>
        {/* dir="auto": a title or subtitle typed by a person may be Arabic or
            English, whatever the app language. */}
        <span className={styles.title} lang={titleLang} dir="auto">
          {title}
        </span>
        {subtitle ? (
          <span className={styles.subtitle} dir="auto">
            {subtitle}
          </span>
        ) : null}
      </span>
      {meta || detail ? (
        <span className={styles.end}>
          {meta ? (
            <span className={styles.meta} lang={metaLang}>
              {meta}
            </span>
          ) : null}
          {detail ? <span className={styles.detail}>{detail}</span> : null}
        </span>
      ) : null}
    </>
  );
  if (href && !disabled) {
    return (
      <li className={styles.item}>
        <Link href={href} className={styles.row}>
          {inner}
        </Link>
      </li>
    );
  }
  if (onClick || disabled) {
    return (
      <li className={styles.item}>
        <button type="button" className={styles.row} onClick={onClick} disabled={disabled}>
          {inner}
        </button>
      </li>
    );
  }
  return (
    <li className={styles.item}>
      <div className={styles.row}>{inner}</div>
    </li>
  );
}

/** A row-shaped placeholder while a list loads. No spinner. */
export function ListRowSkeleton() {
  return (
    <li className={styles.item} aria-hidden="true">
      <div className={[styles.row, styles.skeleton].join(" ")}>
        <span className={styles.iconTile} />
        <span className={styles.text}>
          <span className={styles.barLong} />
          <span className={styles.barShort} />
        </span>
      </div>
    </li>
  );
}

/** A labelled group of rows, such as "Saved captions". */
/**
 * Rows under an optional grey label. A note under the label carries what a
 * reader must know about every row, such as where examples come from.
 */
export function ListGroup({ label, note, children }: { label?: string; note?: string; children: ReactNode }) {
  return (
    <div className={styles.group}>
      {label ? <p className={styles.groupLabel}>{label}</p> : null}
      {note ? <p className={styles.groupNote}>{note}</p> : null}
      <ul className={styles.list}>{children}</ul>
    </div>
  );
}
