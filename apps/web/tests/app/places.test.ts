import eventsFile from "@rawi/glossary/events";
import { describe, expect, it } from "vitest";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { monthsUntil, nextEvent, PLACES, placeById } from "@/lib/app/places";

describe("places", () => {
  it("holds every place that has words, with every word once", () => {
    const counted = PLACES.reduce((sum, place) => sum + place.terms.length, 0);
    const placed = GLOSSARY_TERMS.filter((term) => PLACES.some((place) => place.terms.includes(term))).length;
    expect(counted).toBe(placed);
    expect(PLACES.every((place) => place.terms.length > 0)).toBe(true);
    // Most words first.
    for (let i = 1; i < PLACES.length; i += 1) {
      expect(PLACES[i - 1].terms.length).toBeGreaterThanOrEqual(PLACES[i].terms.length);
    }
  });

  it("names each place in English and Arabic", () => {
    for (const place of PLACES) {
      expect(place.name).not.toBe("");
      expect(place.nameAr).toMatch(/[؀-ۿ]/);
    }
  });

  it("lists each place's events from events.json, in its order, by their first English name", () => {
    const records = eventsFile.events as { id: string; place: string; names_en: string[]; name_ar: string }[];
    for (const place of PLACES) {
      const own = records.filter((record) => record.place === place.id);
      expect(place.events.map((event) => event.id)).toEqual(own.map((record) => record.id));
      expect(place.events.map((event) => event.name)).toEqual(own.map((record) => record.names_en[0]));
      expect(place.events.map((event) => event.nameAr)).toEqual(own.map((record) => record.name_ar));
    }
    expect(placeById("liwa")?.events.find((event) => event.id === "liwa-date-festival")?.name).toBe("Liwa Date Festival");
  });

  it("counts months to an event's season", () => {
    expect(monthsUntil({ months: [12, 1] }, 12)).toBe(0);
    expect(monthsUntil({ months: [12, 1] }, 1)).toBe(0);
    expect(monthsUntil({ months: [12, 1] }, 2)).toBe(10);
    expect(monthsUntil({ months: [7] }, 6)).toBe(1);
  });

  it("picks the event that comes soonest", () => {
    const liwa = placeById("liwa");
    expect(liwa).toBeDefined();
    if (!liwa || liwa.events.length < 2) return;
    const july = nextEvent(liwa, 6);
    const winter = nextEvent(liwa, 11);
    expect(july?.months).toContain(7);
    expect(winter?.months).toContain(12);
  });
});
