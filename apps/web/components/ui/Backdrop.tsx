"use client";

import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { daylightAt } from "@/design/daylight";
import { angleForLoudness, OPEN_ANGLE } from "@/design/mark";
import styles from "./Backdrop.module.css";

export type BackdropGradient = "welcome" | "homeTop" | "card" | "sheetHeader" | "ground";

export type BackdropHandle = {
  /** Brightens the gradient with the speaker's loudness (RMS 0 to 1). */
  setLoudness: (rms: number) => void;
};

type BackdropProps = {
  gradient: BackdropGradient;
  /** Film grain strength for pale or dark grounds; false for none. */
  grain?: "light" | "dark" | false;
  /** A very fine grid; "dark" shows it through the Welcome fold and below it, "all" everywhere. */
  grid?: "dark" | "all" | false;
  /** Slow drift, so the gradient feels alive. */
  alive?: boolean;
  /**
   * Follows the real time of day in Al Dhafra: warm light at sunrise and
   * sunset, deep blue at night, full colour by day. true follows the clock;
   * a Date shows that moment, for the gallery and tests.
   */
  daylight?: boolean | Date;
  className?: string;
  ref?: Ref<BackdropHandle>;
};

/** A screen's gradient ground with grain, grid lines and optional life. */
export function Backdrop({ gradient, grain = "dark", grid = false, alive = false, daylight = false, className, ref }: BackdropProps) {
  const root = useRef<HTMLDivElement>(null);
  const fixedMoment = daylight instanceof Date ? daylight.getTime() : null;
  const followClock = daylight === true;
  // The sun is read on the phone, after the first paint, so the server and
  // the phone draw the same first frame. Following the clock, it is read
  // again every minute and whenever the page comes back into view.
  useEffect(() => {
    const el = root.current;
    if (!el || (fixedMoment === null && !followClock)) return;
    const paint = () => {
      const { dusk, night } = daylightAt(fixedMoment === null ? new Date() : new Date(fixedMoment));
      el.style.setProperty("--dusk", String(dusk));
      el.style.setProperty("--night", String(night));
    };
    paint();
    if (!followClock) return;
    const timer = window.setInterval(paint, 60_000);
    document.addEventListener("visibilitychange", paint);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", paint);
    };
  }, [fixedMoment, followClock]);
  useImperativeHandle(
    ref,
    () => ({
      setLoudness(rms: number) {
        const level = angleForLoudness(rms) / OPEN_ANGLE;
        root.current?.style.setProperty("--level", level.toFixed(3));
      },
    }),
    [],
  );
  return (
    <div
      ref={root}
      className={[styles.backdrop, alive ? styles.alive : "", className ?? ""].join(" ").trim()}
      aria-hidden="true"
    >
      <div className={[styles.base, styles[gradient]].join(" ")}>
        {gradient === "welcome" ? <div className={styles.streaks} /> : null}
      </div>
      {daylight ? (
        <>
          <div className={styles.dusk} />
          <div className={styles.night} />
        </>
      ) : null}
      <div className={styles.glow} />
      {grid ? <div className={[styles.grid, grid === "dark" ? styles.gridDark : ""].join(" ")} /> : null}
      {grain ? (
        <div className={[styles.grain, styles[grain], gradient === "welcome" ? styles.grainFold : ""].join(" ").trim()} />
      ) : null}
    </div>
  );
}
