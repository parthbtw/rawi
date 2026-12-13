"use client";

import {
  createContext,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./DragSheet.module.css";

type HostContext = { setSunk: (sunk: boolean) => void };
const SheetHostContext = createContext<HostContext | null>(null);

/**
 * Wraps a screen's content. While a DragSheet is open, the content behind it
 * sinks a little and dims, and it is made inert so focus stays in the sheet.
 */
export function SheetHost({ children }: { children: ReactNode }) {
  const [sunk, setSunk] = useState(false);
  return (
    <SheetHostContext.Provider value={{ setSunk }}>
      <div className={[styles.host, sunk ? styles.sunk : ""].join(" ")} inert={sunk || undefined}>
        {children}
      </div>
    </SheetHostContext.Provider>
  );
}

type DragSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the sheet. */
  label: string;
  children: ReactNode;
  /** "content": as tall as its content, up to the top gap. "full": up to the top gap. */
  height?: "content" | "full";
};

const CLOSE_DISTANCE = 0.28;
const CLOSE_SPEED = 0.6; // px per ms, downward

/**
 * A sheet that rises from the bottom, follows the finger, snaps back or
 * closes, and stretches a little when pulled past its top. Escape closes it.
 */
export function DragSheet({ open, onClose, label, children, height = "content" }: DragSheetProps) {
  const { t } = useLanguage();
  const host = useContext(SheetHostContext);
  const sheet = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const labelId = useId();
  // "closed" -> "open" -> "closing" -> "closed"
  const [phase, setPhase] = useState<"closed" | "open" | "closing">(open ? "open" : "closed");
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setPhase(open ? "open" : phase === "closed" ? "closed" : "closing");
  }

  useEffect(() => {
    host?.setSunk(phase === "open");
  }, [host, phase]);

  useEffect(() => {
    if (phase !== "open") return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      returnFocus.current?.focus?.({ preventScroll: true });
    };
  }, [phase, onClose]);

  const finishClose = useCallback(() => {
    setPhase((current) => (current === "closing" ? "closed" : current));
  }, []);

  // Dragging: the sheet follows the finger with transform only.
  const drag = useRef<{ startY: number; lastY: number; lastT: number; speed: number; height: number } | null>(null);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const body = sheet.current?.querySelector<HTMLElement>(`.${styles.body}`);
    // Inside scrolled content, the content scrolls instead.
    if (body && body.contains(target) && body.scrollTop > 0) return;
    if (target.closest("button, a, input, textarea, select, [data-no-drag]")) return;
    drag.current = {
      startY: event.clientY,
      lastY: event.clientY,
      lastT: event.timeStamp,
      speed: 0,
      height: sheet.current?.offsetHeight ?? 1,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    sheet.current?.classList.add(styles.dragging);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || !sheet.current) return;
    const dy = event.clientY - state.startY;
    const dt = Math.max(1, event.timeStamp - state.lastT);
    state.speed = (event.clientY - state.lastY) / dt;
    state.lastY = event.clientY;
    state.lastT = event.timeStamp;
    // Past the top it stretches with resistance; down it follows the finger.
    const offset = dy < 0 ? -Math.sqrt(-dy) * 2.2 : dy;
    sheet.current.style.setProperty("--drag", `${offset}px`);
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state || !sheet.current) return;
    sheet.current.classList.remove(styles.dragging);
    const dy = state.lastY - state.startY;
    sheet.current.style.setProperty("--drag", "0px");
    if (dy > state.height * CLOSE_DISTANCE || state.speed > CLOSE_SPEED) onClose();
  };

  const onClient = useSyncExternalStore(subscribeNothing, () => true, () => false);
  if (phase === "closed" || !onClient) return null;
  // Rendered into the body, outside the SheetHost, so the host can be inert.
  return createPortal(
    <div className={[styles.layer, phase === "closing" ? styles.closing : ""].join(" ")}>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        tabIndex={-1}
        className={[styles.sheet, height === "full" ? styles.full : ""].join(" ")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onAnimationEnd={(event) => {
          if (event.target === sheet.current && phase === "closing") finishClose();
        }}
      >
        <span className={styles.grabber} aria-hidden="true" />
        <span id={labelId} className="sr-only">
          {label}
        </span>
        <button type="button" className={styles.closeHit} onClick={onClose}>
          <span className="sr-only">{t.common.close}</span>
        </button>
        <div className={styles.body}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function subscribeNothing() {
  return () => {};
}
