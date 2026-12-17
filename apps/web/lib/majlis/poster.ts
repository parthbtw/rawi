// The printed poster of a Majlis room: an A4 sheet with the room's QR code
// and code, for a wall or a table at a gathering. The poster stores
// nothing: its title lives only on the print page.

import type { MajlisHostRoom } from "@/lib/majlis/types";

// A title longer than this would not fit the poster's first line twice over.
export const POSTER_TITLE_MAX = 60;

/** The print page of a room's poster, opened from the host page. */
export function posterPath(roomId: string): string {
  return `/majlis/host/${encodeURIComponent(roomId)}/poster`;
}

/**
 * Whether Rawi runs as the app installed on the home screen (the manifest's
 * display is standalone). There an iPhone opens a link to a new tab in
 * Safari's own view, which cannot read what the app keeps on the device,
 * such as the host's key, so the poster opens in the same tab instead.
 */
export function inInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
}

/**
 * The title as the poster shows it: one line, spaces tidied, at most
 * POSTER_TITLE_MAX characters. Empty means no title.
 */
export function posterTitle(raw: string | null | undefined): string {
  const tidy = (raw ?? "").replace(/\s+/g, " ").trim();
  return Array.from(tidy).slice(0, POSTER_TITLE_MAX).join("").trim();
}

/**
 * When the room's code stops working, or null when it already has. The
 * server frees a code 24 hours after its room started, also for a room
 * whose captions are kept (supabase/migrations/20261214020000_majlis.sql).
 */
export function codeEndsAt(
  room: Pick<MajlisHostRoom, "code" | "code_expires_at">,
  now: Date = new Date(),
): Date | null {
  if (room.code === null) return null;
  const end = new Date(room.code_expires_at);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return null;
  return end;
}

/**
 * The day and time the code stops, as a poster or the host page writes it,
 * such as "Friday, 18 December at 9:30 PM". The time is the device's own,
 * which at a gathering is the time of everyone reading the poster.
 */
export function formatCodeEnd(end: Date, lang: "en" | "ar", timeZone?: string): string {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-AE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(end);
}

/** The code as the poster prints it: two groups of three digits. */
export function spacedCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}
