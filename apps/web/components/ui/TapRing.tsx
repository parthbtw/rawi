"use client";

import { useEffect } from "react";
import { distance, duration, easing, num } from "@/design/tokens";
import styles from "./TapRing.module.css";

const TARGETS = 'a, button, [role="button"], [role="tab"], [data-tap-ring]';
const BASE_RADIUS = 20;

/**
 * The tap ring: a ring appears around the finger, shrinks to a dot while
 * pressed, then grows and fades. Mount once per page tree. It moves with
 * transform and opacity only and stays off when motion is reduced.
 */
export function TapRing() {
  useEffect(() => {
    const ring = document.createElement("div");
    ring.className = styles.ring;
    ring.setAttribute("aria-hidden", "true");
    document.body.appendChild(ring);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scale = (r: number) => `translate(-50%, -50%) scale(${r / BASE_RADIUS})`;
    let pressed = false;

    const down = (event: PointerEvent) => {
      if (reduced.matches || event.button > 0) return;
      const target = (event.target as Element | null)?.closest(TARGETS);
      if (!target || target.closest("[data-no-tap-ring]") || (target as HTMLButtonElement).disabled) return;
      pressed = true;
      ring.style.left = `${event.clientX}px`;
      ring.style.top = `${event.clientY}px`;
      ring.animate(
        [
          { transform: scale(num(distance.ringStart)), opacity: 1 },
          { transform: scale(num(distance.ringPress)), opacity: 1 },
        ],
        { duration: num(duration.press), easing: easing.press.value, fill: "forwards" },
      );
    };
    const up = () => {
      if (!pressed) return;
      pressed = false;
      ring.animate(
        [
          { transform: scale(num(distance.ringPress)), opacity: 1, offset: 0 },
          { transform: scale(num(distance.ringPress)), opacity: 1, offset: 0.15 },
          { transform: scale(num(distance.ringEnd)), opacity: 0, offset: 1 },
        ],
        { duration: num(duration.tapRing), easing: easing.standard.value, fill: "forwards" },
      );
    };
    document.addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("pointerup", up, { passive: true });
    document.addEventListener("pointercancel", up, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      ring.remove();
    };
  }, []);
  return null;
}
