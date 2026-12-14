"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { Icon } from "./Icon";
import styles from "./InfoRows.module.css";

export type InfoRow = {
  label: string;
  /** Leave out while loading; a soft bar holds the place. */
  value?: string;
  /** Language of the value when it differs from the page, such as "ar". */
  valueLang?: string;
  /** Shows a copy button. A string copies that text instead of the value. */
  copy?: boolean | string;
  /** Makes the value a link. */
  href?: string;
  /**
   * Keeps a long value, such as a link, on one line that ends in an
   * ellipsis. The copy button still copies all of it, screen readers read
   * all of it and a pointer shows it in full. The value takes its own
   * direction, so a link stays left to right in Arabic.
   */
  oneLine?: boolean;
};

type InfoRowsProps = {
  title?: string;
  rows: InfoRow[];
  /** Text for a row whose value is empty. */
  emptyValue?: string;
  /** Leaves out the page margin at the sides, for rows inside a card that has its own padding. */
  flush?: boolean;
};

/** Label and value rows, as on the card detail screen, with optional copy. */
export function InfoRows({ title, rows, emptyValue, flush = false }: InfoRowsProps) {
  const { t } = useLanguage();
  return (
    <section className={[styles.section, flush ? styles.flush : ""].filter(Boolean).join(" ")}>
      {title ? <h2 className={styles.title}>{title}</h2> : null}
      <dl className={styles.rows}>
        {rows.map((row, index) => {
          const oneLine = row.oneLine && row.value ? row.value : null;
          const text = oneLine ? (
            <span className={styles.oneLineText} title={oneLine}>
              {oneLine}
            </span>
          ) : (
            row.value
          );
          const shown =
            row.value === undefined ? (
              <>
                <span className={styles.skeleton} aria-hidden="true" />
                <span className="sr-only">{t.common.loading}</span>
              </>
            ) : row.value === "" ? (
              <span className={styles.empty}>{emptyValue}</span>
            ) : row.href ? (
              <a href={row.href} className={styles.link}>
                {text}
              </a>
            ) : (
              text
            );
          const value = {
            className: [styles.value, oneLine ? styles.oneLine : ""].filter(Boolean).join(" "),
            lang: row.valueLang,
            dir: row.valueLang || oneLine ? ("auto" as const) : undefined,
          };
          const copy = row.copy && row.value ? (typeof row.copy === "string" ? row.copy : row.value) : null;
          return (
            <div key={`${row.label}-${index}`} className={styles.row} style={{ "--row": index } as CSSProperties}>
              <dt className={styles.label}>{row.label}</dt>
              {copy === null ? (
                <dd {...value}>{shown}</dd>
              ) : (
                // A row of a list holds only its label and its value, so the
                // copy button sits inside the value's dd. The value keeps its
                // own language and direction on a box of its own, and the
                // button's name is read in the page's language.
                <dd className={styles.withCopy}>
                  <span {...value}>{shown}</span>
                  <CopyButton text={copy} label={row.label} />
                </dd>
              )}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** A small copy icon; it turns into a tick for a moment after copying. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useLanguage();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <button type="button" className={styles.copy} onClick={copy} aria-label={`${t.common.copy}: ${label}`}>
      <Icon name={state === "copied" ? "check" : "copy"} size={14} />
      <span className="sr-only" role="status">
        {state === "copied" ? t.common.copied : state === "failed" ? t.common.copyFailed : ""}
      </span>
    </button>
  );
}
