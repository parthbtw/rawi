import type { ReactNode } from "react";
import { AppShell } from "@/components/app/AppShell";
import { TEXT_SIZE_BOOT_SCRIPT } from "@/lib/app/settings";

// The app screens: Welcome, Home, Clip, stories, words, Search and More.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Sets the caption size chosen on More before the first paint. */}
      <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_BOOT_SCRIPT }} />
      <AppShell>{children}</AppShell>
    </>
  );
}
