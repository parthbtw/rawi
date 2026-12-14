import type { InfoRow } from "@/components/ui";
import type { Strings } from "@/i18n/strings.en";
import { formatMonths, type Visit } from "@/lib/passport/visit";

// The rows a word sheet shows under a word's meaning, for the passport and
// for any other screen that opens a heritage word.

/**
 * Where and when to meet a word in Al Dhafra: its place and, when an
 * official page dates an event for it, the event's months, name with its
 * page, and publisher. No dated event, no time of year.
 */
export function visitRows(visit: Visit, t: Strings, lang: "en" | "ar"): InfoRow[] {
  const arabic = lang === "ar";
  const rows: InfoRow[] = [];
  if (visit.place) {
    rows.push({ label: t.word.place, value: arabic ? visit.place.nameAr : visit.place.name });
  }
  const event = visit.events[0];
  if (!event) {
    rows.push({ label: t.word.timeOfYear, value: t.word.noTime });
    return rows;
  }
  rows.push(
    { label: t.word.timeOfYear, value: formatMonths(event.months, arabic ? "ar-AE" : "en") },
    {
      label: t.passport.visit.event,
      value: arabic ? event.nameAr : event.name,
      href: arabic && event.linkAr ? event.linkAr : event.link,
    },
    {
      label: t.word.source,
      value: (t.passport.publishers as Record<string, string>)[event.source] ?? event.source,
    },
  );
  return rows;
}
