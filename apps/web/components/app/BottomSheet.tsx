"use client";

import {
  type AnimationEvent as ReactAnimationEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { IconButton } from "@/components/ui";
import styles from "./BottomSheet.module.css";

type BottomSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the sheet, read when it opens. */
  label: string;
  /** Name of the close button. */
  closeLabel: string;
  children: ReactNode;
  /** Test id of the sheet panel. */
  testId?: string;
};

// A drag past this share of the sheet's height, or a quick flick, closes it.
const CLOSE_SHARE = 0.28;
const FLICK_SPEED = 0.6; // px per ms
// Dragging up past the top stretches the sheet by this share of the finger.
const STRETCH = 0.18;

/**
 * A sheet that rises over the page. It follows the finger, snaps open or
 * closed, stretches a little past the top, and dims and sinks the page
 * behind it (any element marked data-page-root). Escape, the scrim and the
 * close button close it, and focus returns to where it was.
 */
export function BottomSheet({ open, onClose, label, closeLabel, children, testId }: BottomSheetProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const drag = useRef<{ startY: number; lastY: number; lastT: number; speed: number } | null>(null);

  if (open && !mounted) {
    setMounted(true);
    setClosing(false);
  }
  if (!open && mounted && !closing) {
    setClosing(true);
  }

  // The page behind dims and sinks while a sheet is open.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.sheetOpen = "true";
    return () => {
      delete root.dataset.sheetOpen;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      returnFocus.current?.focus?.({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const onAnimationEnd = (event: ReactAnimationEvent<HTMLDivElement>) => {
    // Animations inside the sheet bubble up here too; only the sheet's own
    // leaving animation unmounts it.
    if (event.target !== event.currentTarget) return;
    if (closing) {
      setMounted(false);
      setClosing(false);
    }
  };

  const setOffset = (px: number) => {
    panelRef.current?.style.setProperty("--drag", `${px}px`);
  };

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return;
    // Drags start on the grabber area only, so the content can scroll.
    drag.current = { startY: event.clientY, lastY: event.clientY, lastT: event.timeStamp, speed: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    panelRef.current?.classList.add(styles.dragging);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const dy = event.clientY - state.startY;
    const dt = Math.max(1, event.timeStamp - state.lastT);
    state.speed = (event.clientY - state.lastY) / dt;
    state.lastY = event.clientY;
    state.lastT = event.timeStamp;
    setOffset(dy >= 0 ? dy : dy * STRETCH);
  }, []);

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = drag.current;
      drag.current = null;
      const panel = panelRef.current;
      panel?.classList.remove(styles.dragging);
      if (!state || !panel) return;
      const dy = event.clientY - state.startY;
      const height = panel.getBoundingClientRect().height || 1;
      if (dy > height * CLOSE_SHARE || state.speed > FLICK_SPEED) {
        onClose();
      } else {
        setOffset(0);
      }
    },
    [onClose],
  );

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className={[styles.layer, closing ? styles.closing : ""].join(" ")}>
      <button
        type="button"
        className={styles.scrim}
        aria-label={closeLabel}
        tabIndex={-1}
        onClick={onClose}
        data-no-tap-ring
      />
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-testid={testId}
        onAnimationEnd={onAnimationEnd}
      >
        <div
          className={styles.handle}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span className={styles.grabber} aria-hidden="true" />
          <IconButton
            name="close"
            label={closeLabel}
            variant="filled"
            size={14}
            className={styles.close}
            onClick={onClose}
            onPointerDown={(event) => event.stopPropagation()}
          />
        </div>
        <div className={styles.body}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
