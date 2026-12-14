import { useSyncExternalStore } from "react";

// Values that exist only in the browser (the page's address, the phone's
// language, what this device keeps) are read through useSyncExternalStore
// with a fixed server value, so the first render matches the server's.

/** For a value that never changes while the page is open. */
export function subscribeNothing(): () => void {
  return () => {};
}

function onClient(): boolean {
  return true;
}

function onServer(): boolean {
  return false;
}

/** False while rendering on the server and hydrating, true after. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribeNothing, onClient, onServer);
}
