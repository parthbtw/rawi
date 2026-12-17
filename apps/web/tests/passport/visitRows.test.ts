import { describe, expect, it } from "vitest";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import { type Visit, visitFor } from "@/lib/passport/visit";
import { visitRows } from "@/lib/passport/visitRows";

function visit(termId: string): Visit {
  const found = visitFor(termId);
  if (!found) throw new Error(`${termId} is not in the glossary`);
  return found;
}

describe("visitRows", () => {
  it("gives the place, the months, the event page and who published it", () => {
    expect(visitRows(visit("saqr"), en, "en")).toEqual([
      { label: "Place", value: "Madinat Zayed" },
      { label: "Time of year", value: "December and January" },
      {
        label: "Event",
        value: "Al Dhafra Festival in Madinat Zayed",
        href: expect.stringMatching(/^https:\/\/www\.mediaoffice\.abudhabi\/en\//),
      },
      { label: "Source", value: "Abu Dhabi Media Office" },
    ]);
  });

  it("gives the Arabic names and the Arabic page in Arabic", () => {
    expect(visitRows(visit("saqr"), ar, "ar")).toEqual([
      { label: ar.word.place, value: "مدينة زايد" },
      { label: ar.word.timeOfYear, value: "ديسمبر ويناير" },
      {
        label: ar.passport.visit.event,
        value: "مهرجان الظفرة في مدينة زايد",
        href: expect.stringMatching(/^https:\/\/www\.mediaoffice\.abudhabi\/ar\//),
      },
      { label: ar.word.source, value: ar.passport.publishers["Abu Dhabi Media Office"] },
    ]);
  });

  it("gives no time of year, event or source without a dated event", () => {
    expect(visitRows(visit("ghaf"), en, "en")).toEqual([
      { label: "Place", value: "Madinat Zayed" },
      { label: "Time of year", value: "No dated event yet" },
    ]);
  });

  it("leaves out the place when a word has none", () => {
    expect(visitRows({ place: null, events: [] }, en, "en")).toEqual([
      { label: "Time of year", value: "No dated event yet" },
    ]);
  });

  it("uses the English page in Arabic when there is no Arabic one, and names an unknown publisher as given", () => {
    const rows = visitRows(
      {
        place: null,
        events: [
          {
            id: "example",
            name: "Example Festival",
            nameAr: "مهرجان مثال",
            months: [2],
            link: "https://example.org/en",
            linkAr: null,
            source: "Another publisher",
          },
        ],
      },
      ar,
      "ar",
    );
    expect(rows[1]).toEqual({ label: ar.passport.visit.event, value: "مهرجان مثال", href: "https://example.org/en" });
    expect(rows[2]).toEqual({ label: ar.word.source, value: "Another publisher" });
  });
});
