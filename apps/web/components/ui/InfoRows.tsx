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
};

type InfoRowsProps = {
  title?: string;
  rows: InfoRow[];
  /** Text for a row whose value is empty. */
  emptyValue?: string;
};

/** Label and value rows, as on the card detail screen, with optional copy. */
export function InfoRows({ title, rows, emptyValue }: InfoRowsProps) {
  const { t } = useLanguage();
  return (
    <section className={styles.section}>
      {title ? <h2 className={styles.title}>{title}</h2> : null}
      <dl className={styles.rows}>
        {rows.map((row, index) => (
          <div key={`${row.label}-${index}`} className={styles.row} style={{ "--row": index } as CSSProperties}>
            <dt className={styles.label}>{row.label}</dt>
            <dd className={styles.value} lang={row.valueLang} dir={row.valueLang ? "auto" : undefined}>
              {row.value === undefined ? (
                <>
                  <span className={styles.skeleton} aria-hidden="true" />
                  <span className="sr-only">{t.common.loading}</span>
                </>
              ) : row.value === "" ? (
                <span className={styles.empty}>{emptyValue}</span>
              ) : row.href ? (
                <a href={row.href} className={styles.link}>
                  {row.value}
                </a>
              ) : (
                row.value
              )}
            </dd>
            {row.copy && row.value ? (
              <CopyButton text={typeof row.copy === "string" ? row.copy : row.value} label={row.label} />
            ) : null}
          </div>
        ))}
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
