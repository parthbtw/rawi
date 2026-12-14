import type { ReactNode } from "react";
import { AppShell } from "@/components/app/AppShell";

// The same frame as the app screens: it notes where the visitor came from,
// so the back button returns there, and keeps the passport for offline use.
export default function PassportLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
