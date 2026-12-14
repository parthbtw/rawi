"use client";

import { type PointerEvent, type ReactNode, useRef } from "react";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import styles from "./TallCard.module.css";

type TallCardProps = {
  /** Small capitals at the top, such as "VOICE CARD". */
  eyebrow?: string;
  /** The name at the bottom. */
  title: string;
  /** The place under the name. */
  subtitle?: string;
  /** The picture in the middle, such as the woven pattern; the mark if left out. */
  art?: ReactNode;
  /** A label such as "Example, computer voice", always shown on example cards. */
  badge?: string;
  /** The back face, such as the QR code. */
  back?: ReactNode;
  flipped?: boolean;
  /** Shows the flip button; the screen keeps the flipped state. */
  onFlip?: () => void;
  flipLabel?: string;
  /** Tilts and catches the light under the finger. */
  tilt?: boolean;
  /** Language of the title and subtitle, when they differ from the page. */
  lang?: string;
};

/**
 * The tall Voice card: the card gradient with the mark or the woven pattern,
 * a name and a place. It tilts and catches light under the finger and flips
 * to show its QR code.
 */
export function TallCard({
  eyebrow,
  title,
  subtitle,
  art,
  badge,
  back,
  flipped = false,
  onFlip,
  flipLabel,
  tilt = true,
  lang,
}: TallCardProps) {
  const card = useRef<HTMLDivElement>(null);
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!tilt || !card.current) return;
    const rect = card.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(-1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.min(1, Math.max(-1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    card.current.style.setProperty("--tilt-x", x.toFixed(3));
    card.current.style.setProperty("--tilt-y", y.toFixed(3));
    card.current.dataset.touching = "true";
  };
  const onLeave = () => {
    if (!card.current) return;
    card.current.style.setProperty("--tilt-x", "0");
    card.current.style.setProperty("--tilt-y", "0");
    delete card.current.dataset.touching;
  };
  return (
    <div
      ref={card}
      className={[styles.card, flipped ? styles.flipped : "", tilt ? styles.tilting : "", onFlip ? styles.withFlip : ""].join(" ")}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      onPointerUp={onLeave}
      onPointerCancel={onLeave}
    >
      <div className={styles.flipper}>
        <div className={styles.front} aria-hidden={flipped || undefined}>
          <span className={styles.grain} aria-hidden="true" />
          {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
          {badge ? <span className={styles.badge}>{badge}</span> : null}
          <span className={styles.art} aria-hidden="true">
            {art ?? <Mark width={150} decorative />}
          </span>
          {/* The block keeps the page's direction, so the name stays on the
              page's side of the card, clear of the flip button. Each line
              takes the direction of its own text: a name may be typed in
              Arabic or in Latin letters whatever the page language. */}
          <span className={styles.names} lang={lang}>
            <span className={styles.title} dir="auto">
              {title}
            </span>
            {subtitle ? (
              <span className={styles.subtitle} dir="auto">
                {subtitle}
              </span>
            ) : null}
          </span>
          <span className={styles.light} aria-hidden="true" />
        </div>
        {back ? (
          <div className={styles.back} aria-hidden={!flipped || undefined}>
            {back}
          </div>
        ) : null}
      </div>
      {onFlip ? (
        <button type="button" className={styles.flip} onClick={onFlip} aria-pressed={flipped} aria-label={flipLabel}>
          <Icon name={flipped ? "flip" : "qr"} size={17} />
        </button>
      ) : null}
    </div>
  );
}
