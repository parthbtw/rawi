"use client";

import { type ReactNode, useEffect, useRef } from "react";
import styles from "../Gallery.module.css";

/** One group of components on the gallery page. */
export function Section({
  id,
  title,
  note,
  children,
  gridClassName,
}: {
  id: string;
  title: string;
  note?: string;
  children: ReactNode;
  gridClassName?: string;
}) {
  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.sectionTitle} lang="en" dir="ltr">
        {title}
      </h2>
      {note ? (
        <p className={styles.sectionNote} lang="en" dir="ltr">
          {note}
        </p>
      ) : null}
      <div className={[styles.grid, gridClassName ?? ""].join(" ")}>{children}</div>
    </section>
  );
}

type SpecimenProps = {
  /** The state shown, such as "Disabled". */
  label: string;
  children: ReactNode;
  /** A dark ground, for components that sit on black or the night blue. */
  ground?: "light" | "dark" | "band";
  /** Takes the full row. */
  wide?: boolean;
  /** Keeps fixed parts (pills, toasts) inside the cell. */
  contain?: boolean;
};

/** One component in one state, with the state named under it. */
export function Specimen({ label, children, ground = "light", wide = false, contain = false }: SpecimenProps) {
  return (
    <figure className={[styles.specimen, wide ? styles.wide : ""].join(" ")}>
      <div className={[styles.stagebox, styles[ground], contain ? styles.contain : "", ground === "dark" ? "on-dark" : ""].join(" ")}>
        {children}
      </div>
      <figcaption className={styles.caption} lang="en" dir="ltr">
        {label}
      </figcaption>
    </figure>
  );
}

/**
 * A made-up voice for the meters on this page: a smooth loudness curve with
 * pauses, as if someone were speaking. No sound is made or recorded.
 */
export function useDemoVoice(on: boolean, onFrame: (rms: number) => void) {
  const frame = useRef(onFrame);
  useEffect(() => {
    frame.current = onFrame;
  });
  useEffect(() => {
    if (!on) {
      frame.current(0);
      return;
    }
    let id = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      // Syllables at about 4 per second inside phrases of about 2 s, with pauses.
      const phrase = Math.max(0, Math.sin(t * 1.4)) ** 0.6;
      const syllable = 0.55 + 0.45 * Math.sin(t * 25 + Math.sin(t * 3) * 2);
      const rms = 0.002 + phrase * syllable * 0.18;
      frame.current(rms);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [on]);
}
