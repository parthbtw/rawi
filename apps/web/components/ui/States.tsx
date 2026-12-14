"use client";

import type { ReactNode } from "react";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Mark } from "./Mark";
import styles from "./States.module.css";

type Tone = "info" | "waking" | "offline" | "error" | "success";

const TONE_ICON: Record<Exclude<Tone, "waking">, IconName> = {
  info: "word",
  offline: "offline",
  error: "warning",
  success: "check",
};

type BannerProps = {
  tone?: Tone;
  children: ReactNode;
  /** An optional action, such as Try again. */
  action?: { label: string; onClick: () => void };
  /** Colours for a dark ground. */
  onDark?: boolean;
};

/**
 * A one line status at the top of a sheet or screen. "waking" shows the mark
 * breathing while the speech model starts; there are no spinners in Rawi.
 */
export function Banner({ tone = "info", children, action, onDark = false }: BannerProps) {
  const live = tone === "error" ? "alert" : "status";
  return (
    <div className={[styles.banner, styles[tone], onDark ? styles.onDark : ""].join(" ")} role={live}>
      <span className={styles.bannerIcon} aria-hidden="true">
        {tone === "waking" ? <Mark width={22} state="loading" decorative /> : <Icon name={TONE_ICON[tone]} size={16} />}
      </span>
      <span className={styles.bannerText}>{children}</span>
      {action ? (
        <button type="button" className={styles.bannerAction} onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

type StateProps = {
  title: string;
  text?: string;
  action?: { label: string; onClick?: () => void; href?: string };
  /** Colours for a dark ground. */
  onDark?: boolean;
};

/** Nothing here yet: the mark lies flat, like a thread with no voice on it. */
export function EmptyState({ title, text, action, onDark = false }: StateProps) {
  return (
    <div className={[styles.state, onDark ? styles.onDark : ""].join(" ")}>
      <Mark width={64} state="folded" decorative className={styles.stateMark} />
      <p className={styles.stateTitle}>{title}</p>
      {text ? <p className={styles.stateText}>{text}</p> : null}
      {action ? (
        <Button
          variant={onDark ? "light" : "dark"}
          {...(action.href ? { href: action.href } : { onClick: action.onClick })}
        >
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

/** Something failed: what happened in plain words, and a way to try again. */
export function ErrorState({ title, text, action, onDark = false }: StateProps) {
  return (
    <div className={[styles.state, onDark ? styles.onDark : ""].join(" ")} role="alert">
      <span className={styles.errorIcon} aria-hidden="true">
        <Icon name="warning" size={28} />
      </span>
      <p className={styles.stateTitle}>{title}</p>
      {text ? <p className={styles.stateText}>{text}</p> : null}
      {action ? (
        <Button
          variant={onDark ? "light" : "dark"}
          {...(action.href ? { href: action.href } : { onClick: action.onClick })}
        >
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

/** Loading: the mark breathes. Use for a whole screen or a card. */
export function LoadingState({ label, onDark = false }: { label: string; onDark?: boolean }) {
  return (
    <div className={[styles.state, onDark ? styles.onDark : ""].join(" ")} role="status" aria-live="polite">
      <Mark width={96} state="loading" decorative className={styles.stateMark} />
      <p className={styles.stateText}>{label}</p>
    </div>
  );
}

/** A soft placeholder bar or block while content loads. */
export function Skeleton({ width = "100%", height = 12, radius = 6 }: { width?: string | number; height?: number; radius?: number }) {
  return <span className={styles.skeleton} style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

/** A short message above the floating pill that leaves by itself. */
export function Toast({ children, open, onDark = false }: { children: ReactNode; open: boolean; onDark?: boolean }) {
  return (
    <div className={[styles.toastWrap, open ? styles.toastOpen : ""].join(" ")} role="status" aria-live="polite">
      <div className={[styles.toast, onDark ? styles.toastLight : ""].join(" ")}>{open ? children : null}</div>
    </div>
  );
}
