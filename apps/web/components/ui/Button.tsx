"use client";

import Link from "next/link";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import styles from "./Button.module.css";
import { Icon, type IconName } from "./Icon";
import { Mark } from "./Mark";
import { omitProps } from "./props";

const OWN_KEYS = ["variant", "icon", "loading", "block", "children", "className"] as const;

/**
 * light       white pill with a black label, for dark grounds (Start listening)
 * dark        black pill with a white label, for light grounds
 * textLight   a white text button for dark grounds (Join a Majlis)
 * textDark    a black text button for light grounds
 */
export type ButtonVariant = "light" | "dark" | "textLight" | "textDark";

type Common = {
  variant?: ButtonVariant;
  icon?: IconName;
  /** Shows the folding mark instead of the label and blocks presses. */
  loading?: boolean;
  /** Stretches to the full width of its container. */
  block?: boolean;
  children: ReactNode;
  className?: string;
};

type AsButton = Common &
  Omit<ComponentPropsWithoutRef<"button">, keyof Common> & { href?: undefined };
type AsLink = Common &
  Omit<ComponentPropsWithoutRef<typeof Link>, keyof Common> & { href: string };

export type ButtonProps = AsButton | AsLink;

export function Button(props: ButtonProps) {
  const { variant = "light", icon, loading = false, block = false, children, className } = props;
  const classes = [
    styles.button,
    styles[variant],
    block ? styles.block : "",
    loading ? styles.loading : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  const onDark = variant === "light" || variant === "textLight";
  const inner = (
    <>
      <span className={styles.label}>
        {icon ? <Icon name={icon} size={18} /> : null}
        <span>{children}</span>
      </span>
      {loading ? (
        <span className={styles.spinnerless} aria-hidden="true">
          <Mark width={34} state="loading" decorative className={onDark ? styles.markDark : styles.markLight} />
        </span>
      ) : null}
    </>
  );

  if (typeof props.href === "string") {
    const rest = omitProps(props, OWN_KEYS);
    return (
      <Link {...rest} className={classes} aria-busy={loading || undefined}>
        {inner}
      </Link>
    );
  }

  const { disabled, type, ...rest } = omitProps(props as AsButton, OWN_KEYS);
  return (
    <button
      {...rest}
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {inner}
    </button>
  );
}
