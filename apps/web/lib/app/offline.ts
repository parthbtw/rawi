"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

// A screen reached through one of the app's own links is fetched by the app's
// router, never as a page load, so the service worker (public/sw.js) does not
// see it and could not open it offline. Each screen therefore asks the worker
// to keep it, with the build files (scripts, styles, fonts) the page has
// loaded so far: those of the first page load arrive before the worker is in
// charge, and the page needs all of them to run offline.

/**
 * Same-site build files this page has loaded so far, each once, as the page
 * asked for them: a query (such as a deployment id) is part of the address
 * the page will ask for again offline.
 */
export function loadedBuildFiles(entries: readonly { name: string }[], origin: string): string[] {
  const files = new Set<string>();
  for (const entry of entries) {
    try {
      const url = new URL(entry.name);
      url.hash = "";
      if (url.origin === origin && url.pathname.startsWith("/_next/static/")) files.add(url.href);
    } catch {
      // Not an address.
    }
  }
  return [...files];
}

/** Mounted once in the app layout: keeps each screen the visitor opens. */
export function useKeepForOffline(): void {
  const pathname = usePathname();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Not cancelled when the visitor moves on at once: the screen they
    // passed through is kept as well.
    void navigator.serviceWorker.ready.then((registration) => {
      registration.active?.postMessage({
        type: "rawi:keep",
        page: pathname,
        files: loadedBuildFiles(performance.getEntriesByType("resource"), window.location.origin),
      });
    });
  }, [pathname]);
}
