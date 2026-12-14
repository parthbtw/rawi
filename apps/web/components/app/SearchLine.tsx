"use client";

import { type ComponentPropsWithoutRef, type MouseEvent, type ReactNode, useRef } from "react";
import { Morph, SearchField, SearchRow } from "@/components/ui";
import styles from "./SearchLine.module.css";

type SearchLineProps = Omit<ComponentPropsWithoutRef<typeof SearchField>, "className"> & {
  /** Shared element name, so the field carries over between Home and Search. */
  morphName: string;
  /** The header icons after the field, shown while there is no Cancel. */
  actions?: ReactNode;
  /** Shows a Cancel after the field, which stays in view while typing. */
  cancel?: { label: string; onCancel: () => void } | null;
};

/**
 * The header search line: the design's SearchRow, and a Cancel beside it
 * while searching. SearchRow fades its own icons away while its field has
 * focus, so the Cancel sits outside the row, where it stays visible and
 * takes taps while the visitor types; the field then spans its row.
 */
export function SearchLine({ morphName, actions, cancel, ...field }: SearchLineProps) {
  const lineRef = useRef<HTMLDivElement>(null);

  const onCancel = (event: MouseEvent<HTMLButtonElement>) => {
    cancel?.onCancel();
    const input = lineRef.current?.querySelector("input");
    // From the keyboard, stay in the field. After a tap, put the phone's
    // keyboard away, as a Cancel does.
    if (event.detail === 0) input?.focus();
    else input?.blur();
  };

  return (
    <div ref={lineRef} className={styles.line}>
      <div className={styles.grow}>
        <SearchRow
          field={
            <Morph name={morphName}>
              <SearchField {...field} className={cancel ? styles.full : undefined} />
            </Morph>
          }
        >
          {cancel ? null : actions}
        </SearchRow>
      </div>
      {cancel ? (
        <button type="button" className={styles.cancel} onClick={onCancel}>
          {cancel.label}
        </button>
      ) : null}
    </div>
  );
}
