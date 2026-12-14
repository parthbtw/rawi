import eventsFile from "@rawi/glossary/events";
import { GLOSSARY_TERMS, type GlossaryTerm } from "@/lib/glossary/terms";
import { visitFor, type VisitEvent, type VisitPlace } from "@/lib/passport/visit";

// The Al Dhafra places of Home's Places tab, from packages/glossary: each
// place with the heritage words that belong to it and the event to come
// back for. Nothing here is typed by hand.

export type AppPlace = VisitPlace & {
  terms: GlossaryTerm[];
  /** Events held at this place, in the order of events.json. */
  events: VisitEvent[];
};

type EventRecord = {
  id: string;
  place: string;
  names_en: string[];
  name_ar: string;
  months: number[];
  link: string;
  link_ar: string | null;
  source: string;
};

function eventsAt(placeId: string): VisitEvent[] {
  return (eventsFile.events as EventRecord[])
    .filter((event) => event.place === placeId)
    .map((event) => ({
      id: event.id,
      name: event.names_en[0],
      nameAr: event.name_ar,
      months: [...event.months],
      link: event.link,
      linkAr: event.link_ar,
      source: event.source,
    }));
}

function build(): AppPlace[] {
  const byPlace = new Map<string, { place: VisitPlace; terms: GlossaryTerm[] }>();
  for (const term of GLOSSARY_TERMS) {
    const place = visitFor(term.id)?.place;
    if (!place) continue;
    const entry = byPlace.get(place.id) ?? { place, terms: [] };
    entry.terms.push(term);
    byPlace.set(place.id, entry);
  }
  return [...byPlace.values()]
    .map(({ place, terms }) => ({ ...place, terms, events: eventsAt(place.id) }))
    .sort((a, b) => b.terms.length - a.terms.length || a.name.localeCompare(b.name));
}

/** Every place that has at least one heritage word, most words first. */
export const PLACES: AppPlace[] = build();

export function placeById(id: string): AppPlace | undefined {
  return PLACES.find((place) => place.id === id);
}

/** Months from `month` until the season of an event, 0 while it runs. */
export function monthsUntil(event: Pick<VisitEvent, "months">, month: number): number {
  if (event.months.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...event.months.map((m) => (m - month + 12) % 12));
}

/** The event at a place that comes soonest from the given month (1 to 12). */
export function nextEvent(place: Pick<AppPlace, "events">, month: number): VisitEvent | null {
  let best: VisitEvent | null = null;
  for (const event of place.events) {
    if (best === null || monthsUntil(event, month) < monthsUntil(best, month)) best = event;
  }
  return best;
}
