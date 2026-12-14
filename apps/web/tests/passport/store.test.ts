import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SEEN_KEY,
  STORAGE_KEY,
  canKeepWords,
  clearPassport,
  collect,
  getPassport,
  getSeenIds,
  getServerPassport,
  hasWord,
  markSeen,
  resetPassportCacheForTests,
  subscribe,
} from "@/lib/passport/store";

const MORNING = new Date("2026-12-14T08:00:00Z");
const EVENING = new Date("2026-12-14T18:30:00Z");

function stored(): unknown {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function storedIds(): string[] {
  return (stored() as { words: { id: string }[] }).words.map((word) => word.id);
}

function heardOnce(id: string, at: Date, source: string) {
  return {
    id,
    firstHeard: at.toISOString(),
    lastHeard: at.toISOString(),
    times: 1,
    sources: [source],
  };
}

beforeEach(() => {
  window.localStorage.clear();
  resetPassportCacheForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("collect", () => {
  it("adds new words in the order heard and says which are new", () => {
    expect(collect(["dabbas", "gahwa"], "clip", MORNING)).toEqual(["dabbas", "gahwa"]);
    expect(getPassport().words.map((word) => word.id)).toEqual(["dabbas", "gahwa"]);
    expect(getPassport().words[0]).toEqual({
      id: "dabbas",
      firstHeard: "2026-12-14T08:00:00.000Z",
      lastHeard: "2026-12-14T08:00:00.000Z",
      times: 1,
      sources: ["clip"],
    });
  });

  it("ignores ids that are not in the glossary and repeats in one call", () => {
    expect(collect(["not-a-term", "gahwa", "gahwa"], "listen", MORNING)).toEqual(["gahwa"]);
    expect(getPassport().words).toHaveLength(1);
    expect(getPassport().words[0].times).toBe(1);
  });

  it("counts a word heard again without calling it new", () => {
    collect(["gahwa"], "clip", MORNING);
    expect(collect(["gahwa", "dallah"], "majlis", EVENING)).toEqual(["dallah"]);
    const gahwa = getPassport().words[0];
    expect(gahwa.times).toBe(2);
    expect(gahwa.firstHeard).toBe("2026-12-14T08:00:00.000Z");
    expect(gahwa.lastHeard).toBe("2026-12-14T18:30:00.000Z");
    expect(gahwa.sources).toEqual(["clip", "majlis"]);
  });

  it("lists each place a word was heard once", () => {
    collect(["gahwa"], "clip", MORNING);
    collect(["gahwa"], "clip", EVENING);
    expect(getPassport().words[0]).toMatchObject({ times: 2, sources: ["clip"] });
  });

  it("does nothing for an empty or unknown list", () => {
    const listener = vi.fn();
    const stop = subscribe(listener);
    expect(collect([], "clip")).toEqual([]);
    expect(collect(["nothing"], "clip")).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    stop();
  });
});

describe("storage", () => {
  it("keeps the words in localStorage for the next visit", () => {
    collect(["saqr", "burqa"], "story", MORNING);
    resetPassportCacheForTests();
    expect(getPassport().words.map((word) => word.id)).toEqual(["saqr", "burqa"]);
    expect(stored()).toMatchObject({ version: 1 });
  });

  it("keeps only ids, dates, counts and sources", () => {
    collect(["saqr"], "listen", MORNING);
    expect(stored()).toEqual({
      version: 1,
      words: [
        {
          id: "saqr",
          firstHeard: "2026-12-14T08:00:00.000Z",
          lastHeard: "2026-12-14T08:00:00.000Z",
          times: 1,
          sources: ["listen"],
        },
      ],
    });
  });

  it.each([
    ["not json at all", "{"],
    [
      "another version",
      JSON.stringify({ version: 2, words: [heardOnce("saqr", MORNING, "clip")] }),
    ],
    ["no version", JSON.stringify({ words: [heardOnce("saqr", MORNING, "clip")] })],
    ["no list of words", JSON.stringify({ version: 1, words: "saqr" })],
  ])("treats %s as an empty passport", (_label, raw) => {
    window.localStorage.setItem(STORAGE_KEY, raw);
    expect(getPassport().words).toEqual([]);
  });

  it("drops stored words that are malformed, unknown or repeated", () => {
    const good = heardOnce("saqr", MORNING, "clip");
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        words: [
          good,
          { ...good },
          { ...good, id: "gone-from-the-glossary" },
          { ...good, id: "gahwa", times: 0 },
          { ...good, id: "burqa", sources: "clip" },
          { ...good, id: "finjan", lastHeard: 5 },
          null,
        ],
      }),
    );
    expect(getPassport().words).toEqual([good]);
  });

  it("keeps a word heard somewhere this version does not know", () => {
    const word = { ...heardOnce("dallah", MORNING, "majlis"), sources: ["later", "majlis"] };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, words: [word] }));
    expect(getPassport().words).toEqual([{ ...word, sources: ["majlis"] }]);
  });

  it("keeps the words another tab collected while this one was not listening", () => {
    collect(["saqr"], "clip", MORNING);
    // Another tab adds gahwa, and this tab gets no storage event.
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        words: [heardOnce("saqr", MORNING, "clip"), heardOnce("gahwa", MORNING, "majlis")],
      }),
    );
    expect(collect(["gahwa", "dallah"], "card", EVENING)).toEqual(["dallah"]);
    expect(getPassport().words.map((word) => word.id)).toEqual(["saqr", "gahwa", "dallah"]);
    expect(getPassport().words[1]).toMatchObject({ times: 2, sources: ["majlis", "card"] });
    expect(storedIds()).toEqual(["saqr", "gahwa", "dallah"]);
  });

  it("still collects when localStorage cannot be opened", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(collect(["saqr"], "clip", MORNING)).toEqual(["saqr"]);
    expect(hasWord("saqr")).toBe(true);
  });

  it("still collects when reading localStorage fails", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, words: [heardOnce("gahwa", MORNING, "clip")] }),
    );
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("refused", "SecurityError");
    });
    expect(getPassport().words).toEqual([]);
    expect(collect(["saqr"], "clip", MORNING)).toEqual(["saqr"]);
    expect(hasWord("saqr")).toBe(true);
  });

  it("still collects when localStorage is full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(collect(["saqr"], "clip", MORNING)).toEqual(["saqr"]);
    expect(getPassport().words).toHaveLength(1);
  });

  it("empties the passport on this phone", () => {
    collect(["saqr"], "clip", MORNING);
    clearPassport();
    expect(getPassport().words).toEqual([]);
    expect(stored()).toBeNull();
  });
});

describe("subscribe", () => {
  it("returns the same passport until it changes", () => {
    const first = getPassport();
    expect(getPassport()).toBe(first);
    collect(["saqr"], "clip", MORNING);
    expect(getPassport()).not.toBe(first);
  });

  it("listens for other tabs only while someone is subscribed", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const stopFirst = subscribe(() => undefined);
    const stopSecond = subscribe(() => undefined);
    expect(add.mock.calls.filter(([type]) => type === "storage")).toHaveLength(1);
    stopFirst();
    expect(remove.mock.calls.filter(([type]) => type === "storage")).toHaveLength(0);
    stopSecond();
    expect(remove.mock.calls.filter(([type]) => type === "storage")).toHaveLength(1);
    expect(remove.mock.calls[0][1]).toBe(add.mock.calls.find(([type]) => type === "storage")?.[1]);
  });

  it("tells listeners about new words and stops when asked", () => {
    const listener = vi.fn();
    const stop = subscribe(listener);
    collect(["saqr"], "clip", MORNING);
    clearPassport();
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    collect(["gahwa"], "clip", MORNING);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("follows words collected in another tab", () => {
    const listener = vi.fn();
    const stop = subscribe(listener);
    expect(getPassport().words).toEqual([]);
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        words: [
          {
            id: "gahwa",
            firstHeard: "2026-12-14T08:00:00.000Z",
            lastHeard: "2026-12-14T08:00:00.000Z",
            times: 1,
            sources: ["majlis"],
          },
        ],
      }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPassport().words.map((word) => word.id)).toEqual(["gahwa"]);
    stop();
  });

  it("follows a passport emptied in another tab", () => {
    collect(["saqr"], "clip", MORNING);
    const listener = vi.fn();
    const stop = subscribe(listener);
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPassport().words).toEqual([]);
    stop();
  });

  it("ignores storage events about other things", () => {
    collect(["saqr"], "clip", MORNING);
    const before = getPassport();
    const listener = vi.fn();
    const stop = subscribe(listener);
    window.localStorage.setItem("rawi.lang", "ar");
    window.dispatchEvent(new StorageEvent("storage", { key: "rawi.lang" }));
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    expect(listener).not.toHaveBeenCalled();
    expect(getPassport()).toBe(before);
    stop();
  });

  it("gives the server an empty passport", () => {
    collect(["saqr"], "clip", MORNING);
    expect(getServerPassport().words).toEqual([]);
  });
});

describe("canKeepWords", () => {
  it("says yes where the browser keeps words, and leaves nothing behind", () => {
    expect(canKeepWords()).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it("says no where the browser refuses to keep anything, as in some private windows", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    expect(canKeepWords()).toBe(false);
  });

  it("says no where the page cannot reach storage at all", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Access is denied.", "SecurityError");
    });
    expect(canKeepWords()).toBe(false);
  });
});

describe("words seen in the passport", () => {
  it("starts with none and remembers each word once", () => {
    expect(getSeenIds().size).toBe(0);
    markSeen(["gahwa", "saqr"]);
    markSeen(["saqr", "dallah"]);
    expect([...getSeenIds()]).toEqual(["gahwa", "saqr", "dallah"]);
    expect(JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "null")).toEqual(["gahwa", "saqr", "dallah"]);
  });

  it("writes nothing when every word was already seen", () => {
    markSeen(["gahwa"]);
    const write = vi.spyOn(Storage.prototype, "setItem");
    markSeen(["gahwa"]);
    markSeen([]);
    expect(write).not.toHaveBeenCalled();
  });

  it("reads a damaged record as nothing seen", () => {
    window.localStorage.setItem(SEEN_KEY, "not json");
    expect(getSeenIds().size).toBe(0);
    window.localStorage.setItem(SEEN_KEY, JSON.stringify({ gahwa: true }));
    expect(getSeenIds().size).toBe(0);
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(["gahwa", 7, null]));
    expect([...getSeenIds()]).toEqual(["gahwa"]);
  });

  it("carries on where the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    expect(() => markSeen(["gahwa"])).not.toThrow();
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Access is denied.", "SecurityError");
    });
    expect(getSeenIds().size).toBe(0);
    expect(() => markSeen(["gahwa"])).not.toThrow();
  });

  it("forgets the seen words when the passport is emptied, so they press in again", () => {
    collect(["gahwa"], "clip", MORNING);
    markSeen(["gahwa"]);
    clearPassport();
    expect(getSeenIds().size).toBe(0);
    expect(window.localStorage.getItem(SEEN_KEY)).toBeNull();
  });
});
