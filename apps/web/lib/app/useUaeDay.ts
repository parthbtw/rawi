"use client";

import { useSyncExternalStore } from "react";
import { msToNextUaeMidnight, uaeDay } from "./dailyWord";

// Tells React to look at the date again just after midnight in the UAE, and
// whenever the page comes back into view: a phone asleep at midnight may not
// run the timer on time.
function subscribe(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      onChange();
      arm();
    }, msToNextUaeMidnight(Date.now()) + 500);
  };
  const wake = () => {
    onChange();
    arm();
  };
  arm();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("pageshow", wake);
  window.addEventListener("focus", wake);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("pageshow", wake);
    window.removeEventListener("focus", wake);
  };
}

/**
 * Today's date in the UAE as a day number (see uaeDay). Home is built ahead
 * on the server, so the server and the first paint have no date (null).
 */
export function useUaeDay(): number | null {
  return useSyncExternalStore(subscribe, () => uaeDay(Date.now()), () => null);
}
