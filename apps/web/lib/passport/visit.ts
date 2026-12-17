import glossary from "@rawi/glossary";
import eventsFile from "@rawi/glossary/events";

// Where and when a visitor can meet a heritage word in Al Dhafra, from
// packages/glossary/events.json. Every month comes from a dated edition on
// an official page, so a word with no event has a place but no time of year.

export type VisitPlace = {
  id: string;
  name: string;
  nameAr: string;
};

export type VisitEvent = {
  id: string;
  name: string;
  nameAr: string;
  // Months 1 to 12 in the order of the event's season, for example [12, 1].
  months: number[];
  link: string;
  linkAr: string | null;
  // Who publishes the link, for example "Abu Dhabi Media Office".
  source: string;
};

export type Visit = {
  place: VisitPlace | null;
  // Best first. The first event gives the time of year to come back.
  events: VisitEvent[];
};

type PlaceRecord = {
  id: string;
  names_en: string[];
  name_ar: string;
};

type EventRecord = {
  id: string;
  names_en: string[];
  name_ar: string;
  // Set for an event held in several places, whose months are only those of
  // its stages at its own place, for example "Al Dhafra Festival in Madinat
  // Zayed". Screens show it so that nobody takes those months for the whole
  // event.
  name_with_place?: { en: string; ar: string };
  months: number[];
  link: string;
  link_ar: string | null;
  source: string;
};

const PLACES = new Map<string, VisitPlace>(
  (eventsFile.places as PlaceRecord[]).map((place) => [
    place.id,
    { id: place.id, name: place.names_en[0], nameAr: place.name_ar },
  ]),
);

const EVENTS = new Map<string, VisitEvent>(
  (eventsFile.events as EventRecord[]).map((event) => [
    event.id,
    {
      id: event.id,
      name: event.name_with_place?.en ?? event.names_en[0],
      nameAr: event.name_with_place?.ar ?? event.name_ar,
      months: [...event.months],
      link: event.link,
      linkAr: event.link_ar,
      source: event.source,
    },
  ]),
);

type TermVisitRecord = {
  id: string;
  place: string | null;
  events: string[];
};

const TERM_VISITS = new Map<string, TermVisitRecord>(
  (glossary.terms as TermVisitRecord[]).map((term) => [term.id, term]),
);

// The place and events of a glossary term, or undefined for an unknown id.
export function visitFor(termId: string): Visit | undefined {
  const term = TERM_VISITS.get(termId);
  if (term === undefined) {
    return undefined;
  }
  const place = term.place === null ? null : (PLACES.get(term.place) ?? null);
  const events = term.events
    .map((id) => EVENTS.get(id))
    .filter((event): event is VisitEvent => event !== undefined);
  return { place, events };
}

// The months of an event as words, for example "December and January" or
// "ديسمبر ويناير". The names come from the browser's own Intl data.
export function formatMonths(months: readonly number[], locale: string): string {
  const monthName = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  });
  const names = months.map((month) =>
    monthName.format(new Date(Date.UTC(2026, month - 1, 15))),
  );
  return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(
    names,
  );
}
