"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { Icon } from "./Icon";
import styles from "./Keypad.module.css";

export type CodeState = "typing" | "checking" | "wrong" | "right";

type CodeFieldProps = {
  value: string;
  length?: number;
  state?: CodeState;
  /** Accessible name, such as "Room code". */
  label: string;
  /** Read out with the state, such as "Wrong code. Try again." */
  message?: string;
  /** Lets a hardware keyboard type into the field. */
  onChange?: (value: string) => void;
};

/**
 * The code being typed, in large digits. New digits pop in, the cursor
 * blinks after the last one, a wrong code shakes and a right one turns solid.
 */
export function CodeField({ value, length = 6, state = "typing", label, message, onChange }: CodeFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const messageId = useId();
  const digits = value.split("").slice(0, length);
  return (
    <div className={[styles.field, styles[state]].join(" ")} onClick={() => input.current?.focus()}>
      {/* The real field: screen readers and hardware keyboards use it; the
          on-screen keypad stands in for the phone's own keyboard. */}
      <input
        ref={input}
        className={styles.input}
        value={value}
        inputMode="none"
        autoComplete="one-time-code"
        aria-label={label}
        aria-describedby={message ? messageId : undefined}
        aria-invalid={state === "wrong" || undefined}
        maxLength={length}
        onChange={(event) => onChange?.(event.target.value.replace(/\D/g, "").slice(0, length))}
        readOnly={!onChange}
      />
      <div className={styles.digits} aria-hidden="true" dir="ltr" key={state === "wrong" ? `wrong-${value}` : "steady"}>
        {Array.from({ length }, (_, index) => (
          <span key={index} className={styles.slot}>
            {digits[index] !== undefined ? (
              <span key={`${index}-${digits[index]}`} className={styles.digit}>
                {digits[index]}
              </span>
            ) : null}
            {index === digits.length && state === "typing" ? <span className={styles.cursor} /> : null}
          </span>
        ))}
      </div>
      <p id={messageId} className={styles.message} role={state === "wrong" ? "alert" : "status"}>
        {message}
      </p>
    </div>
  );
}

type KeypadProps = {
  onDigit: (digit: string) => void;
  onDelete: () => void;
  /** The key left of zero, such as Scan a QR code. */
  extraKey?: { label: string; icon: ReactNode; onPress: () => void };
  disabled?: boolean;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** The number keys. Keys press down; the phone vibrates where it can. */
export function Keypad({ onDigit, onDelete, extraKey, disabled = false }: KeypadProps) {
  const { t } = useLanguage();
  // Hardware keys work too while the keypad is on screen.
  const handlers = useRef({ onDigit, onDelete });
  useEffect(() => {
    handlers.current = { onDigit, onDelete };
  });
  useEffect(() => {
    if (disabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // A field that takes typing (such as an editable CodeField) handles
      // its own keys, so a digit is never typed twice.
      const target = event.target;
      if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && !target.readOnly) return;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (/^[0-9]$/.test(event.key)) handlers.current.onDigit(event.key);
      else if (event.key === "Backspace") handlers.current.onDelete();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled]);
  const press = (action: () => void) => () => {
    navigator.vibrate?.(8);
    action();
  };
  return (
    <div className={styles.keypad} dir="ltr">
      {KEYS.map((key) => (
        <button key={key} type="button" className={styles.key} onClick={press(() => onDigit(key))} disabled={disabled}>
          {key}
        </button>
      ))}
      {extraKey ? (
        <button type="button" className={[styles.key, styles.extra].join(" ")} onClick={extraKey.onPress} disabled={disabled}>
          {extraKey.icon}
          <span className="sr-only">{extraKey.label}</span>
        </button>
      ) : (
        <span />
      )}
      <button type="button" className={styles.key} onClick={press(() => onDigit("0"))} disabled={disabled}>
        0
      </button>
      <button
        type="button"
        className={[styles.key, styles.extra].join(" ")}
        onClick={press(onDelete)}
        disabled={disabled}
        aria-label={t.keypad.delete}
      >
        <Icon name="back" size={20} />
      </button>
    </div>
  );
}
