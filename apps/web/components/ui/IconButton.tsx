"use client";

import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./IconButton.module.css";
import { omitProps } from "./props";

const OWN_KEYS = ["name", "label", "variant", "tone", "size", "className"] as const;

/**
 * plain    just the icon, for headers (Join a Majlis, Word passport)
 * filled   the icon on a round tile, for actions such as copy or close
 */
type Common = {
  name: IconName;
  /** Accessible name; icon buttons never rely on the picture alone. */
  label: string;
  variant?: "plain" | "filled";
  /** Colour scheme of the ground the button sits on. */
  tone?: "onDark" | "onLight";
  size?: number;
  className?: string;
};

type AsButton = Common & Omit<ComponentPropsWithoutRef<"button">, keyof Common> & { href?: undefined };
type AsLink = Common & Omit<ComponentPropsWithoutRef<typeof Link>, keyof Common> & { href: string };

export function IconButton(props: AsButton | AsLink) {
  const { name, label, variant = "plain", tone = "onLight", size = 17, className } = props;
  const classes = [styles.button, styles[variant], styles[tone], className ?? ""].filter(Boolean).join(" ");
  if (typeof props.href === "string") {
    const rest = omitProps(props, OWN_KEYS);
    return (
      <Link {...rest} className={classes} aria-label={label}>
        <Icon name={name} size={size} />
      </Link>
    );
  }
  const { type, ...rest } = omitProps(props as AsButton, OWN_KEYS);
  return (
    <button {...rest} type={type ?? "button"} className={classes} aria-label={label}>
      <Icon name={name} size={size} />
    </button>
  );
}
