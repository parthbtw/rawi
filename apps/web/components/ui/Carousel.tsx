"use client";

import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { distance, num } from "@/design/tokens";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Carousel.module.css";

type CardCarouselProps = {
  /** The cards, usually TallCards. */
  children: ReactNode[];
  index: number;
  onIndexChange: (index: number) => void;
  /** Accessible name, such as "Your Voice cards". */
  label: string;
  /**
   * Shows the pager under the cards, where it changes shape with the finger
   * as the cards are dragged. Pass true, or the plus button's action and
   * label. Left out, a screen can still place its own Pager.
   */
  pager?: true | { onAdd?: () => void; addLabel?: string };
};

/**
 * A row of tall cards that travels as one under the finger. The card in the
 * middle stands straight; its neighbours stay tilted and peek in at the edge.
 */
export function CardCarousel({ children, index, onIndexChange, label, pager }: CardCarouselProps) {
  const { t, number } = useLanguage();
  // The position in cards lives on the root, so the slides and the pager
  // under them read the same number while a finger drags.
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; lastX: number; lastT: number; speed: number; moved: boolean } | null>(null);
  const count = children.length;
  const sign = () => (track.current && getComputedStyle(track.current).direction === "rtl" ? -1 : 1);
  // Read from the token file, not the built CSS, which may rewrite units.
  const travel = () => num(distance.cardTravel);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    drag.current = { x: event.clientX, lastX: event.clientX, lastT: event.timeStamp, speed: 0, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || !track.current) return;
    const dx = event.clientX - state.x;
    if (!state.moved && Math.abs(dx) < 6) return;
    if (!state.moved) {
      state.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      root.current?.classList.add(styles.dragging);
    }
    const dt = Math.max(1, event.timeStamp - state.lastT);
    state.speed = (event.clientX - state.lastX) / dt;
    state.lastX = event.clientX;
    state.lastT = event.timeStamp;
    let position = index - (dx * sign()) / travel();
    // Past the first or last card the row stretches a little.
    if (position < 0) position = -Math.sqrt(-position) * 0.35;
    if (position > count - 1) position = count - 1 + Math.sqrt(position - (count - 1)) * 0.35;
    root.current?.style.setProperty("--pos", position.toFixed(4));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    drag.current = null;
    if (!state || !state.moved || !track.current) return;
    root.current?.classList.remove(styles.dragging);
    const dx = state.lastX - state.x;
    const flick = Math.abs(state.speed) > 0.35 ? -Math.sign(state.speed) * sign() : 0;
    const raw = index - (dx * sign()) / travel();
    const target = Math.round(flick !== 0 && Math.abs(raw - index) < 0.5 ? index + flick : raw);
    const next = Math.max(0, Math.min(count - 1, target));
    root.current?.style.setProperty("--pos", String(next));
    if (next !== index) onIndexChange(next);
    // A drag is not a tap on the card under the finger.
    event.preventDefault();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: sign(), ArrowLeft: -sign() }[event.key];
    if (!step) return;
    event.preventDefault();
    onIndexChange(Math.max(0, Math.min(count - 1, index + step)));
  };

  return (
    <div
      ref={root}
      className={styles.carousel}
      style={{ "--pos": index } as CSSProperties}
      role="group"
      aria-roledescription={t.carousel.roleDescription}
      aria-label={label}
      // The row itself takes focus, so the arrow keys reach it even when the
      // cards and the pager hold nothing else to focus.
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div
        ref={track}
        className={styles.track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(event) => {
          if (root.current?.classList.contains(styles.dragging)) event.stopPropagation();
        }}
      >
        {children.map((child, i) => (
          <div
            key={i}
            className={styles.slide}
            style={{ "--i": i, zIndex: count - Math.abs(i - index) } as CSSProperties}
            aria-hidden={i !== index || undefined}
            inert={i !== index || undefined}
          >
            {child}
          </div>
        ))}
      </div>
      {pager ? (
        <div className={styles.carouselPager}>
          <Pager
            count={count}
            index={index}
            onAdd={pager === true ? undefined : pager.onAdd}
            addLabel={pager === true ? undefined : pager.addLabel}
          />
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {t.carousel.position.replace("{n}", number(index + 1)).replace("{total}", number(count))}
      </p>
    </div>
  );
}

type PagerProps = {
  count: number;
  index: number;
  /** Shows a small plus after the dots, for making a new card. */
  onAdd?: () => void;
  addLabel?: string;
};

/**
 * Dots under the cards; the active one stretches into a pill and slides.
 * Inside a CardCarousel (its pager prop) it follows the finger.
 */
export function Pager({ count, index, onAdd, addLabel }: PagerProps) {
  const width = count * 14 + 17 + (onAdd ? 14 : 0) - 7;
  return (
    <div className={styles.pager} style={{ "--active": index, width } as CSSProperties}>
      <span className={styles.dots} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={styles.dot} style={{ "--i": i } as CSSProperties} />
        ))}
        <span className={styles.active} />
      </span>
      {onAdd ? (
        <button
          type="button"
          className={styles.add}
          style={{ "--i": count } as CSSProperties}
          onClick={onAdd}
          aria-label={addLabel}
        >
          <span className={styles.plus} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
