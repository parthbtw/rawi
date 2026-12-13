"use client";

import { type KeyboardEvent, type ReactNode, useRef } from "react";
import styles from "./Choice.module.css";

export type ChoiceOption = {
  value: string;
  label: string;
  /** Language of the label, such as "hi" for a Hindi language name. */
  lang?: string;
  disabled?: boolean;
};

type ChoiceGroupProps = {
  /** Accessible name, such as "Length of the recording". */
  label: string;
  options: ChoiceOption[];
  value: string;
  onChange: (value: string) => void;
  /** pills: outlined pills in rows. cards: white cards on the grey band. */
  look?: "pills" | "cards";
  /** Optional leading picture for each card, such as a flag-free icon tile. */
  leading?: (option: ChoiceOption) => ReactNode;
};

/**
 * One choice from a few: outlined pills with a black outline on the chosen
 * one, or white cards on the grey band. Arrow keys move the choice.
 */
export function ChoiceGroup({ label, options, value, onChange, look = "pills", leading }: ChoiceGroupProps) {
  const group = useRef<HTMLDivElement>(null);
  const enabled = options.filter((o) => !o.disabled);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const map: Record<string, number> = {
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
      ArrowDown: 1,
      ArrowUp: -1,
    };
    const step = map[event.key];
    if (!step) return;
    event.preventDefault();
    const index = enabled.findIndex((o) => o.value === value);
    const next = enabled[(index + step + enabled.length) % enabled.length];
    onChange(next.value);
    group.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  const content = (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      className={look === "pills" ? styles.pills : styles.cards}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!enabled.some((o) => o.value === value) && option === enabled[0]) ? 0 : -1}
            disabled={option.disabled}
            data-value={option.value}
            className={[look === "pills" ? styles.pill : styles.card, selected ? styles.selected : ""].join(" ")}
            onClick={() => onChange(option.value)}
          >
            {look === "cards" && leading ? <span className={styles.leading}>{leading(option)}</span> : null}
            <span lang={option.lang}>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
  return look === "cards" ? <Band>{content}</Band> : content;
}

/** The full width grey band that holds white cards. */
export function Band({ children }: { children: ReactNode }) {
  return <div className={styles.band}>{children}</div>;
}
