"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { Backdrop, Mark, Sheet } from "@/components/ui";
import styles from "./Study.module.css";

type StudyFrameProps = {
  /** The screen's title, in the dark top. */
  title: string;
  /** A sentence under the title. */
  text?: string;
  /** The mark above the title: open, breathing while a clip loads, or none. */
  mark?: "open" | "loading" | null;
  /** Controls in the top bar: a back button at the start. */
  barStart?: ReactNode;
  /** More in the dark top, under the text, such as the Play button. */
  hero?: ReactNode;
  /** Changes with each step: the page moves to the top and the title takes focus. */
  stepKey: string;
  children: ReactNode;
};

// Whether a study screen has been on show in this tab. Each step is its own
// component and each clip its own key, so every step mounts a new frame:
// a ref inside the frame would call every step the first.
let shownBefore = false;

/** For tests: the next frame counts as the first screen again. */
export function resetStudyFrameForTests(): void {
  shownBefore = false;
}

/**
 * The frame of every study screen, after Home's composition: the dark
 * gradient top with the title, and the white sheet with the content.
 */
export function StudyFrame({ title, text, mark = "open", barStart, hero, stepKey, children }: StudyFrameProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // A new step starts at its title, for eyes and for screen readers: after
    // Next clip at the foot of a page, the next clip opens at its Play
    // button. The first screen keeps the browser's own focus.
    if (!shownBefore) {
      shownBefore = true;
      return;
    }
    window.scrollTo({ top: 0 });
    titleRef.current?.focus({ preventScroll: true });
  }, [stepKey]);

  return (
    <main className={styles.screen}>
      <div className={styles.top}>
        <Backdrop gradient="homeTop" grain="dark" />
        <div className={`${styles.topContent} on-dark`}>
          <div className={styles.bar}>{barStart ?? <span aria-hidden="true" />}</div>
          <div className={styles.hero}>
            {mark ? (
              <Mark width={56} state={mark} decorative className={styles.mark} />
            ) : null}
            <h1 ref={titleRef} tabIndex={-1} className={`type-title-1 ${styles.title}`}>
              {title}
            </h1>
            {text ? <p className={`type-body-long ${styles.lead}`}>{text}</p> : null}
            {hero}
          </div>
        </div>
      </div>
      <Sheet className={styles.sheet}>{children}</Sheet>
    </main>
  );
}
