"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";

// Remembers whether this tab has moved between Rawi's own screens, so a back
// button can go back the way the visitor came, and goes to a sensible screen
// instead when the page was opened straight from a link.

let previousPath: string | null = null;
let currentPath: string | null = null;

/** Mounted once in the app layout: notes each screen the visitor opens. */
export function useNoteNavigation(): void {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === currentPath) return;
    previousPath = currentPath;
    currentPath = pathname;
  }, [pathname]);
}

/** True when the visitor reached this screen from another Rawi screen. */
export function cameFromApp(): boolean {
  return previousPath !== null;
}

/** A back action: the previous Rawi screen, or the fallback address. */
export function useBack(fallback: string): () => void {
  const router = useRouter();
  return useCallback(() => {
    if (cameFromApp()) router.back();
    else router.push(fallback);
  }, [router, fallback]);
}

export function resetNavigationForTests(): void {
  previousPath = null;
  currentPath = null;
}
