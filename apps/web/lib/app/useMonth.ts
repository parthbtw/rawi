"use client";

import { useSyncExternalStore } from "react";

function subscribeNothing(): () => void {
  return () => {};
}

/**
 * This month on the visitor's phone, 1 to 12. The page is built ahead on
 * the server, so the server and the first paint have no month (null).
 */
export function useMonth(): number | null {
  return useSyncExternalStore(
    subscribeNothing,
    () => new Date().getMonth() + 1,
    () => null,
  );
}
