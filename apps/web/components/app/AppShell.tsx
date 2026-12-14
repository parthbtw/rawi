"use client";

import type { ReactNode } from "react";
import { TapRing } from "@/components/ui";
import { useNoteNavigation } from "@/lib/app/navigation";
import { useKeepForOffline } from "@/lib/app/offline";

/**
 * Around every app screen: the tap ring, where the visitor came from, and
 * keeping each opened screen for offline use.
 */
export function AppShell({ children }: { children: ReactNode }) {
  useNoteNavigation();
  useKeepForOffline();
  return (
    <>
      {children}
      <TapRing />
    </>
  );
}
