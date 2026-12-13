import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { angleForLoudness, OPEN_ANGLE } from "@/design/mark";
import type { LiveLine, MissedPhrase } from "@/lib/live";
import {
  englishReserve,
  glowAsRms,
  ListenSession,
  listenItems,
  marksOf,
  termIdsOf,
  wordsBefore,
} from "../../app/listen/session";

function line(id: number, text: string, piece = id): LiveLine {
  return { id, piece, start: id, end: id + 1, text, arrivedAt: 0 };
}

function missed(piece: number): MissedPhrase {
  return { piece, start: piece, end: piece + 1, reason: "failed" };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ListenSession", () => {
  it("hands each line on once, oldest first", () => {
    const session = new ListenSession(1, { onChange: () => undefined, send: vi.fn() });
    const a = line(0, "السلام عليكم");
    const b = line(1, "أنا من الظفرة");
    expect(session.unseen([a])).toEqual([a]);
    expect(session.unseen([a, b])).toEqual([b]);
    expect(session.unseen([a, b])).toEqual([]);
    session.dispose();
  });

  it("remembers the words each line brought into the passport", () => {
    const session = new ListenSession(1, { onChange: () => undefined, send: vi.fn() });
    expect(session.newWordsOf(3)).toBeUndefined();
    session.setNewWords(3, ["liwa"]);
    expect(session.newWordsOf(3)).toEqual(["liwa"]);
    session.dispose();
  });

  it("counts words in flight for the counter and never goes below zero", () => {
    const session = new ListenSession(1, { onChange: () => undefined, send: vi.fn() });
    const heard: number[] = [];
    const unsubscribe = session.subscribeFlights(() => heard.push(session.getFlights()));
    session.addFlights(2);
    session.addFlights(-1);
    session.addFlights(-5);
    unsubscribe();
    session.addFlights(1);
    expect(heard).toEqual([2, 1, 0]);
    expect(session.getFlights()).toBe(1);
    session.dispose();
  });

  it("runs later work on time and drops it when disposed", () => {
    const session = new ListenSession(1, { onChange: () => undefined, send: vi.fn() });
    const ran: string[] = [];
    session.later(() => ran.push("soon"), 100);
    session.later(() => ran.push("late"), 1000);
    session.later(() => ran.push("past"), -50);
    vi.advanceTimersByTime(100);
    expect(ran).toEqual(["past", "soon"]);
    session.dispose();
    vi.advanceTimersByTime(2000);
    expect(ran).toEqual(["past", "soon"]);
  });
});

describe("heritage words in a line", () => {
  // Sentences the stub speech model says (services/asr/rawi_asr/stub.py).
  const dhafra = line(0, "أنا من أهل الظفرة وبخبركم عن حياتنا قبل");
  const liwa = line(1, "كنا نسكن في ليوا بين النخيل والرمال");

  it("marks glossary terms where they stand in the caption", () => {
    const marks = marksOf(dhafra);
    expect(marks).toHaveLength(1);
    const [mark] = marks;
    expect(dhafra.text.slice(mark.start, mark.end)).toBe("الظفرة");
    expect(mark.id).toBe("al-dhafra");
    expect(marksOf(liwa).map((m) => liwa.text.slice(m.start, m.end))).toContain("ليوا");
  });

  it("searches a line once", () => {
    expect(marksOf(dhafra)).toBe(marksOf(dhafra));
  });

  it("finds nothing in a line without heritage words", () => {
    expect(marksOf(line(2, "السلام عليكم ورحمة الله وبركاته"))).toEqual([]);
  });

  it("lists each term once, in reading order", () => {
    expect(
      termIdsOf([
        { start: 0, end: 3, id: "b" },
        { start: 5, end: 8, id: "a" },
        { start: 9, end: 12, id: "b" },
      ]),
    ).toEqual(["b", "a"]);
  });

  it("counts the words before a position", () => {
    expect(wordsBefore(dhafra.text, 0)).toBe(0);
    expect(wordsBefore(dhafra.text, dhafra.text.indexOf("الظفرة"))).toBe(3);
    expect(wordsBefore("  one   two ", 9)).toBe(2);
  });
});

describe("listenItems", () => {
  it("puts missed phrases between lines in the order they were heard", () => {
    const items = listenItems([line(0, "a", 0), line(1, "b", 2), line(2, "c", 2)], [missed(1), missed(3)]);
    expect(items.map((item) => item.key)).toEqual(["line-0", "missed-1", "line-1", "line-2", "missed-3"]);
  });

  it("never moves an item already shown when a new one comes", () => {
    const first = listenItems([line(0, "a", 0)], [missed(1)]).map((item) => item.key);
    const later = listenItems([line(0, "a", 0), line(1, "b", 2)], [missed(1)]).map((item) => item.key);
    expect(later.slice(0, first.length)).toEqual(first);
  });
});

describe("englishReserve", () => {
  it("keeps one to four lines, more for longer captions", () => {
    expect(englishReserve("", 40)).toBe(1);
    expect(englishReserve("كلمة", 40)).toBe(1);
    expect(englishReserve("أنا من أهل الظفرة وبخبركم عن حياتنا قبل", 40)).toBe(2);
    expect(englishReserve("ا".repeat(500), 40)).toBe(4);
    // A very narrow line still counts at least ten letters a line.
    expect(englishReserve("ا".repeat(20), 0)).toBe(3);
  });
});

describe("glowAsRms", () => {
  it("gives back the loudness the mark maps to the same opening", () => {
    expect(glowAsRms(0)).toBe(0);
    expect(glowAsRms(Number.NaN)).toBe(0);
    for (const glow of [0.1, 0.25, 0.5, 0.75, 1]) {
      expect(angleForLoudness(glowAsRms(glow)) / OPEN_ANGLE).toBeCloseTo(glow, 6);
    }
    expect(glowAsRms(3)).toBeCloseTo(glowAsRms(1), 12);
  });
});
