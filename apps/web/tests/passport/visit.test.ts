import { describe, expect, it } from "vitest";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { formatMonths, visitFor } from "@/lib/passport/visit";

describe("visitFor", () => {
  it("gives a date word its festival in Liwa in July", () => {
    const visit = visitFor("dabbas");
    expect(visit?.place).toEqual({ id: "liwa", name: "Liwa", nameAr: "ليوا" });
    expect(visit?.events[0]).toMatchObject({
      id: "liwa-date-festival",
      name: "Liwa Date Festival",
      months: [7],
      source: "Abu Dhabi Media Office",
    });
    expect(visit?.events[0].link).toMatch(/^https:\/\/www\.mediaoffice\.abudhabi\/en\//);
    expect(visit?.events[0].linkAr).toMatch(/^https:\/\/www\.mediaoffice\.abudhabi\/ar\//);
  });

  it("points Tal Moreeb to itself and to the winter festival held around it", () => {
    const visit = visitFor("tal-moreeb");
    expect(visit?.place?.name).toBe("Tal Moreeb");
    expect(visit?.events.map((event) => event.id)).toEqual(["liwa-international-festival"]);
    expect(visit?.events[0].months).toEqual([12, 1]);
    expect(visit?.events[0].source).toBe("Visit Abu Dhabi");
  });

  it("keeps a word's events best first, as the glossary lists them", () => {
    expect(visitFor("haqayiq")?.events.map((event) => event.id)).toEqual([
      "al-dhafra-festival",
      "al-dhafra-camel-racing-festival",
    ]);
    expect(visitFor("qasida")?.events.map((event) => event.id)).toEqual([
      "liwa-international-festival",
      "al-dhafra-book-festival",
    ]);
  });

  it("names the Al Dhafra Festival with Madinat Zayed, whose months are only its stages there", () => {
    // The festival starts in late October elsewhere in Abu Dhabi. Its months
    // here are those of its Madinat Zayed stages, so its name says so.
    const festival = visitFor("bisht")?.events[0];
    expect(festival).toMatchObject({
      id: "al-dhafra-festival",
      name: "Al Dhafra Festival in Madinat Zayed",
      nameAr: "مهرجان الظفرة في مدينة زايد",
      months: [12, 1],
    });
    // An event held at one place keeps its own name.
    expect(visitFor("bisht")?.events[1]).toMatchObject({
      id: "al-sila-marine-festival",
      name: "Al Sila Marine Festival",
      nameAr: "مهرجان السلع البحري",
    });
  });

  it("gives a pearling word a place and no time of year", () => {
    expect(visitFor("lulu")).toEqual({
      place: { id: "dalma", name: "Dalma Island", nameAr: "جزيرة دلما" },
      events: [],
    });
  });

  it("knows nothing about an unknown id", () => {
    expect(visitFor("not-a-term")).toBeUndefined();
  });

  it("gives every glossary word a place", () => {
    const without = GLOSSARY_TERMS.filter((term) => !visitFor(term.id)?.place);
    expect(without).toEqual([]);
  });
});

describe("formatMonths", () => {
  it.each([
    [[7], "en", "July"],
    [[12, 1], "en", "December and January"],
    [[11, 12], "en", "November and December"],
    [[4, 5, 6, 10, 11], "en", "April, May, June, October, and November"],
    [[12, 1], "ar-AE", "ديسمبر ويناير"],
  ])("writes %j in %s as %s", (months, locale, expected) => {
    expect(formatMonths(months, locale)).toBe(expected);
  });
});
