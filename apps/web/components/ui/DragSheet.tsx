"use client";

import {
  createContext,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./DragSheet.module.css";

type HostContext = {
  /**
   * Marks a sheet as open and returns the function that releases it. The
   * newest open sheet is on top; the page and every sheet under it are inert.
   */
  claim: (id: string, layer: HTMLElement | null) => () => void;
  /**
   * While the only open sheet is dragged down, the page behind follows the
   * finger: 0 is fully sunk and dimmed, 1 is back in place.
   */
  follow: (id: string, progress: number) => void;
  /** The finger let go: the page settles, back under the sheet or free of it. */
  settle: (id: string, closing: boolean) => void;
};
const SheetHostContext = createContext<HostContext | null>(null);

/**
 * Wraps a screen's content. While a DragSheet is open, the content behind it
 * sinks a little and fades towards black, and it is made inert so focus stays
 * in the sheet. Dragging the sheet down brings the page back with the finger.
 * With two sheets open (a confirm over a word sheet), only the top one takes
 * focus.
 */
export function SheetHost({ children }: { children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  const stack = useRef<{ id: string; layer: HTMLElement | null }[]>([]);
  const [sunk, setSunk] = useState(false);
  const value = useMemo<HostContext>(() => {
    // The only sheet open, the one whose drag the page follows.
    const alone = (id: string) => stack.current.length === 1 && stack.current[0].id === id;
    // inert, the sunk look and the black ground are set on the elements at
    // once rather than on the next render, so a sheet that closes can hand
    // focus back in the same commit and the page never jumps.
    const apply = () => {
      const open = stack.current;
      const any = open.length > 0;
      const el = page.current;
      if (el) {
        el.inert = any;
        el.classList.toggle(styles.sunk, any);
        if (!any) {
          el.classList.remove(styles.following);
          el.style.removeProperty("--sheet-follow");
        }
      }
      document.body.toggleAttribute("data-sheet-open", any);
      open.forEach((entry, index) => {
        if (entry.layer) entry.layer.inert = index < open.length - 1;
      });
      setSunk(any);
    };
    return {
      claim(id, layer) {
        stack.current = [...stack.current.filter((entry) => entry.id !== id), { id, layer }];
        apply();
        return () => {
          stack.current = stack.current.filter((entry) => entry.id !== id);
          apply();
        };
      },
      follow(id, progress) {
        const el = page.current;
        if (!el || !alone(id)) return;
        el.classList.add(styles.following);
        el.style.setProperty("--sheet-follow", Math.min(1, Math.max(0, progress)).toFixed(3));
      },
      settle(id, closing) {
        const el = page.current;
        if (!el || !alone(id)) return;
        el.classList.remove(styles.following);
        // A sheet that closes leaves the page where the finger left it; the
        // release then lets it rise the rest of the way.
        if (!closing) el.style.setProperty("--sheet-follow", "0");
      },
    };
  }, []);
  // The ground behind the page eases between white and black only on screens
  // that have sheets.
  useEffect(() => {
    document.body.setAttribute("data-sheet-host", "");
    return () => {
      document.body.removeAttribute("data-sheet-host");
      document.body.removeAttribute("data-sheet-open");
    };
  }, []);
  return (
    <SheetHostContext.Provider value={value}>
      <div ref={page} className={[styles.host, sunk ? styles.sunk : ""].join(" ")}>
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
  const layer = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const sheetId = useId();
  const labelId = useId();
  // "closed" -> "open" -> "closing" -> "closed"
  const [phase, setPhase] = useState<"closed" | "open" | "closing">(open ? "open" : "closed");
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setPhase(open ? "open" : phase === "closed" ? "closed" : "closing");
  }
  // The portal needs the document, so the first render while the page
  // hydrates draws nothing. The effects below wait for it: a sheet that is
  // open from the start still takes focus and its place in the host once it
  // is drawn.
  const onClient = useSyncExternalStore(subscribeNothing, () => true, () => false);

  // Declared before the focus effect on purpose: React runs cleanups in
  // order, so the page stops being inert before focus goes back to it.
  useEffect(() => {
    if (phase !== "open" || !host || !onClient) return;
    return host.claim(sheetId, layer.current);
  }, [host, phase, sheetId, onClient]);

  // A screen often passes a new onClose on every render. Reading it through
  // an effect event keeps the effect below from running again, which would
  // take focus back from a sheet opened on top of this one.
  const closeFromKey = useEffectEvent(() => onClose());
  useEffect(() => {
    if (phase !== "open" || !onClient) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      // Only the sheet on top closes; a sheet under it is inert.
      if (event.key === "Escape" && !layer.current?.inert) closeFromKey();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const target = returnFocus.current;
      if (!target?.isConnected) return;
      target.focus({ preventScroll: true });
      // Try once more after the next paint if something still held focus.
      if (document.activeElement !== target) {
        requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
    };
  }, [phase, onClient]);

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
    layer.current?.classList.add(styles.dragging);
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
    // Pulled down, the scrim lifts and the page behind comes back with it.
    const pull = Math.min(1, Math.max(0, dy / state.height));
    layer.current?.style.setProperty("--pull", pull.toFixed(3));
    host?.follow(sheetId, pull);
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state || !sheet.current) return;
    sheet.current.classList.remove(styles.dragging);
    layer.current?.classList.remove(styles.dragging);
    const dy = state.lastY - state.startY;
    const closing = dy > state.height * CLOSE_DISTANCE || state.speed > CLOSE_SPEED;
    host?.settle(sheetId, closing);
    if (closing) {
      // The sheet leaves from where the finger let go, and so does its scrim.
      onClose();
      return;
    }
    sheet.current.style.setProperty("--drag", "0px");
    layer.current?.style.setProperty("--pull", "0");
  };

  if (phase === "closed" || !onClient) return null;
  // Rendered into the body, outside the SheetHost, so the host can be inert.
  return createPortal(
    <div ref={layer} className={[styles.layer, phase === "closing" ? styles.closing : ""].join(" ")}>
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
