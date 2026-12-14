"use client";

import Link from "next/link";
import type { Ref } from "react";
import { Icon } from "./Icon";
import { Mark, type MarkHandle } from "./Mark";
import { RollingNumber } from "./RollingNumber";
import styles from "./FloatingPill.module.css";

export type PillRecording = {
  /** Seconds recorded so far. */
  seconds: number;
  onStop: () => void;
  stopLabel: string;
  /** The time as screen readers hear it, such as plural(t.pill.recordingFor, seconds). */
  timerLabel: string;
  /**
   * Waiting: between the tap and the microphone opening, and between Stop and
   * the last captions. The mark folds and unfolds (the loading state, never a
   * spinner) and Stop does nothing. Stop stays focusable, so a screen reader
   * keeps its place through a long wait.
   */
  busy?: boolean;
};

type FloatingPillProps = {
  /** Accessible name of the navigation. */
  label: string;
  homeLabel: string;
  recordLabel: string;
  moreLabel: string;
  homeHref?: string;
  recordHref?: string;
  moreHref?: string;
  onRecord?: () => void;
  onMore?: () => void;
  current?: "home" | "more" | null;
  /** While set, the mark grows into the recorder in place: meter, timer, stop. */
  recording?: PillRecording | null;
  /** Drives the recorder's mark as a voice meter (setLoudness). */
  meterRef?: Ref<MarkHandle>;
};

/** The white pill that floats over the bottom of Home: home, the mark, more. */
export function FloatingPill({
  label,
  homeLabel,
  recordLabel,
  moreLabel,
  homeHref = "/",
  recordHref,
  moreHref,
  onRecord,
  onMore,
  current = "home",
  recording = null,
  meterRef,
}: FloatingPillProps) {
  const record = (
    <>
      <Mark width={22} decorative />
      <span className="sr-only">{recordLabel}</span>
    </>
  );
  const on = recording !== null;
  return (
    <nav className={[styles.pill, on ? styles.recording : ""].join(" ")} aria-label={label}>
      <div className={styles.navItems} inert={on || undefined}>
        <Link
          href={homeHref}
          className={[styles.item, styles.home, current === "home" ? styles.current : ""].join(" ")}
          aria-current={current === "home" ? "page" : undefined}
          aria-label={homeLabel}
        >
          <Icon name="home" size={17} />
        </Link>
        {recordHref ? (
          <Link href={recordHref} className={[styles.item, styles.mark].join(" ")}>
            {record}
          </Link>
        ) : (
          <button type="button" className={[styles.item, styles.mark].join(" ")} onClick={onRecord}>
            {record}
          </button>
        )}
        <span className={styles.divider} aria-hidden="true" />
        {moreHref ? (
          <Link
            href={moreHref}
            className={[styles.item, styles.more, current === "more" ? styles.current : ""].join(" ")}
            aria-label={moreLabel}
          >
            <Icon name="more" size={17} />
          </Link>
        ) : (
          <button type="button" className={[styles.item, styles.more].join(" ")} aria-label={moreLabel} onClick={onMore}>
            <Icon name="more" size={17} />
          </button>
        )}
      </div>
      {on ? (
        <div className={styles.recorder}>
          <span className={styles.recMark} aria-hidden="true">
            {/* One mark for both states, so meterRef stays attached through a wait. */}
            <Mark width={26} state={recording.busy ? "loading" : "meter"} decorative ref={meterRef} />
          </span>
          <span className={styles.timer}>
            <RollingNumber value={recording.seconds} format="time" rollIn={false} label={recording.timerLabel} />
          </span>
          <button
            type="button"
            className={styles.stop}
            onClick={recording.busy ? undefined : recording.onStop}
            aria-label={recording.stopLabel}
            aria-disabled={recording.busy || undefined}
            aria-busy={recording.busy || undefined}
            data-no-tap-ring={recording.busy ? "" : undefined}
          >
            <span className={styles.stopSquare} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </nav>
  );
}
