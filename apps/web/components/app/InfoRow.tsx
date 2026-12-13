"use client";

import { type ReactNode, useState } from "react";
import { Icon } from "@/components/ui";
import styles from "./InfoRow.module.css";

type InfoRowProps = {
  label: string;
  children: ReactNode;
  /** Text copied by the copy button; no button when absent. */
  copyText?: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** Language of the value when it differs from the page. */
  valueLang?: string;
  valueDir?: "ltr" | "rtl" | "auto";
  testId?: string;
  valueTestId?: string;
};

/** A label and its value, as in the info rows under a tall card. */
export function InfoRow({
  label,
  children,
  copyText,
  copyLabel,
  copiedLabel,
  valueLang,
  valueDir,
  testId,
  valueTestId,
}: InfoRowProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Copying can be refused; the text is still on screen to select.
    }
  };
  return (
    <div className={styles.row} data-testid={testId}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value} lang={valueLang} dir={valueDir} data-testid={valueTestId}>
        {children}
      </dd>
      {copyText ? (
        <button
          type="button"
          className={styles.copy}
          onClick={copy}
          aria-label={copied ? copiedLabel : copyLabel}
        >
          <Icon name={copied ? "check" : "copy"} size={15} />
        </button>
      ) : null}
    </div>
  );
}

/** The list that holds info rows. */
export function InfoList({ children }: { children: ReactNode }) {
  return <dl className={styles.list}>{children}</dl>;
}
