"use client";

import type { ReactNode } from "react";
import { TapRing } from "@/components/ui";
import { useNoteNavigation } from "@/lib/app/navigation";

/** Around every app screen: the tap ring, and where the visitor came from. */
export function AppShell({ children }: { children: ReactNode }) {
  useNoteNavigation();
  return (
    <>
      {children}
      <TapRing />
    </>
  );
}
