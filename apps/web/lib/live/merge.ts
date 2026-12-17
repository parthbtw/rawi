// Joins the captions of two pieces that share audio around a cut made
// without a pause (see cutter.ts). The shared audio was heard twice, so its
// words are in both captions, and a word that the cut split shows up as a
// broken word at the end of the first caption or the start of the second.
//
// The words of the two captions are lined up where they agree. The first
// caption is kept up to the agreeing words and the second from there on, so
// every word appears once and the broken words at the two edges are dropped.
// Where both captions have the same word in different forms, the copy
// further from its own edge is kept, because the model heard more of it.
//
// When no word agrees, the shared audio is split at the cut instead. Each
// word is placed in time by its letters, and shows from the caption that
// heard it on its own side of the cut, so no word is lost or doubled
// unless the estimate is off by half a word.

import { normalise } from "@/lib/arabic/normalise";

// How many words at the edge of each caption are compared.
const EDGE_WORDS = 8;
// Two forms of a word agree when this share of their letters line up.
const SIMILAR = 0.75;
// Words shorter than this (after normalising) must match exactly.
const SHORT_WORD = 4;
// The shared audio (2 s with the default overlap, see tuning.ts) holds four
// to seven words. A run of agreeing words with more words than this between
// it and the cut is a chance match elsewhere in the captions, not the shared
// audio.
const MAX_DISTANCE = 8;
// A word that ends a sentence ends with one of these marks, before any
// closing quote or bracket.
const SENTENCE_END = /[.!?\u061f\u2026]["'\u00bb\u201d)\]]*$/u;

type Word = { text: string; key: string };

function words(text: string): Word[] {
  const out: Word[] = [];
  for (const token of text.split(/\s+/)) {
    if (token === "") continue;
    const key = normalise(token).replace(/\s+/g, "");
    if (key === "" && out.length > 0) {
      // Punctuation on its own stays with the word before it.
      out[out.length - 1].text += ` ${token}`;
    } else {
      out.push({ text: token, key });
    }
  }
  return out;
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(
        above + 1,
        previous[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[b.length];
}

export function sameWord(a: string, b: string): boolean {
  if (a === "" || b === "") return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) < SHORT_WORD) return false;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length) >= SIMILAR;
}

export type MergeInput = {
  // The caption that ends with the shared audio, as one line placed in the
  // session's time (seconds).
  before: TimedLine;
  // The lines of the next caption that may hold the shared audio, in order.
  after: readonly TimedLine[];
  // The moment of the cut, in the middle of the shared audio.
  cut: number;
};

export type MergeResult = {
  before: string;
  after: string;
  // How the two were joined: on agreeing words, or by time.
  method: "words" | "time" | "none";
};

export function mergeShared(input: MergeInput): MergeResult {
  const timedA = timedWords([input.before]);
  const timedB = timedWords(input.after);
  const a = timedA.map((timed) => timed.word);
  const b = timedB.map((timed) => timed.word);
  if (a.length === 0 || b.length === 0) {
    return {
      before: input.before.text.trim(),
      after: input.after.map((line) => line.text).join(" ").trim(),
      method: "none",
    };
  }

  // The longest run of agreeing words between the end of `a` and the start
  // of `b`. Ties go to the run nearest the cut.
  const aFrom = Math.max(0, a.length - EDGE_WORDS);
  const bUntil = Math.min(b.length, EDGE_WORDS);
  let best: { i: number; j: number; length: number; distance: number } | null = null;
  for (let i = aFrom; i < a.length; i += 1) {
    for (let j = 0; j < bUntil; j += 1) {
      let length = 0;
      while (
        i + length < a.length &&
        j + length < b.length &&
        sameWord(a[i + length].key, b[j + length].key)
      ) {
        length += 1;
      }
      if (length === 0) continue;
      // A single agreeing word of one or two letters is too weak to trust.
      if (length === 1 && a[i].key.length < 3) continue;
      const distance = a.length - (i + length) + j;
      if (
        best === null ||
        length > best.length ||
        (length === best.length && distance < best.distance)
      ) {
        best = { i, j, length, distance };
      }
    }
  }

  if (best !== null && best.distance <= MAX_DISTANCE) {
    // Along the run, keep each word from the caption that heard more of it.
    let fromA = 0;
    for (let t = 0; t < best.length; t += 1) {
      const roomInA = a.length - 1 - (best.i + t);
      const roomInB = best.j + t;
      if (roomInA >= roomInB) fromA = t + 1;
    }
    const kept = [...a.slice(0, best.i + fromA), ...b.slice(best.j + fromA)];
    const split = best.i + fromA;
    return {
      before: kept.slice(0, split).map((w) => w.text).join(" "),
      after: kept.slice(split).map((w) => w.text).join(" "),
      method: "words",
    };
  }

  // No word agrees: each caption keeps the words heard on its own side of
  // the cut.
  const keepA = wordsBefore(timedA, input.cut);
  const dropB = wordsBefore(timedB, input.cut);
  return {
    before: a.slice(0, keepA).map((w) => w.text).join(" "),
    after: b.slice(dropB).map((w) => w.text).join(" "),
    method: "time",
  };
}

// How many words, from the first, have their middle before `at`.
function wordsBefore(timed: readonly { middle: number }[], at: number): number {
  const index = timed.findIndex((word) => word.middle >= at);
  return index === -1 ? timed.length : index;
}

// The words of a run of caption lines, read as words() reads their joined
// text, each with the estimated middle of its time: a word takes its share
// of its own line's letters (see wordEnds).
function timedWords(lines: readonly TimedLine[]): { word: Word; middle: number }[] {
  const out: { word: Word; middle: number }[] = [];
  for (const line of lines) {
    const own = words(line.text);
    // Punctuation that opens a line stays with the word before it.
    while (own.length > 0 && (own[0] as Word).key === "" && out.length > 0) {
      const last = out[out.length - 1] as { word: Word; middle: number };
      last.word = { ...last.word, text: `${last.word.text} ${(own.shift() as Word).text}` };
    }
    const ends = wordEnds(own, line.start, line.end);
    own.forEach((word, i) => {
      const start = i === 0 ? line.start : (ends[i - 1] as number);
      out.push({ word, middle: (start + (ends[i] as number)) / 2 });
    });
  }
  return out;
}

// The estimated end of each word of a caption that runs from `start` to
// `end` (seconds). The service gives no word times, so each word takes its
// share of the caption's letters, plus one for the gap after it.
function wordEnds(list: readonly Word[], start: number, end: number): number[] {
  const weights = list.map((word) => Math.max(1, word.key.length) + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0, end - start);
  let sum = 0;
  return weights.map((weight) => {
    sum += weight;
    return start + (span * sum) / total;
  });
}

export type TimeSplit = {
  // The words estimated to end by the moment, and the words after them.
  first: string;
  second: string;
  // Estimated end of the first part: the line's start when it is empty.
  time: number;
};

// Splits a caption line that runs from `start` to `end` (seconds) at the
// moment `at`, each word placed by its letters (see wordEnds). At least
// `keepLast` words stay in the second part.
export function splitAtTime(
  text: string,
  start: number,
  end: number,
  at: number,
  keepLast = 1,
): TimeSplit {
  const list = words(text);
  const ends = wordEnds(list, start, end);
  let count = 0;
  while (count < list.length - keepLast && ends[count] <= at + 1e-9) count += 1;
  return splitAfter(list, ends, start, count);
}

// Splits a caption line that runs from `start` to `end` after the last
// word that ends a sentence, so the first part holds whole sentences and
// the second the words after them. The first part is empty when no word
// ends a sentence. With `upTo`, only the line's first `upTo` words are
// split, timed as part of the whole line, and the words after them are
// left out.
export function splitAfterSentence(
  text: string,
  start: number,
  end: number,
  upTo = Number.POSITIVE_INFINITY,
): TimeSplit {
  const all = words(text);
  const list = all.slice(0, Math.max(0, Math.min(all.length, upTo)));
  let count = list.length;
  while (count > 0 && !SENTENCE_END.test((list[count - 1] as Word).text)) count -= 1;
  return splitAfter(list, wordEnds(all, start, end), start, count);
}

function splitAfter(
  list: readonly Word[],
  ends: readonly number[],
  start: number,
  count: number,
): TimeSplit {
  return {
    first: list.slice(0, count).map((w) => w.text).join(" "),
    second: list.slice(count).map((w) => w.text).join(" "),
    time: count === 0 ? start : (ends[count - 1] as number),
  };
}

// Words in a caption, counted as mergeShared counts them.
export function countWords(text: string): number {
  return words(text).length;
}

// Takes the first `count` words off a run of caption lines, counting the
// lines' words as one text, as mergeShared does when it is given them
// joined. Lines left with no words are dropped.
export function dropLeadingWords<T extends { text: string }>(
  lines: readonly T[],
  count: number,
): T[] {
  let seen = 0;
  const kept = lines.map((line) => {
    const tokens: string[] = [];
    for (const token of line.text.split(/\s+/)) {
      if (token === "") continue;
      // Punctuation on its own goes with the word before it, as in words().
      if (seen === 0 || normalise(token).replace(/\s+/g, "") !== "") seen += 1;
      if (seen > count) tokens.push(token);
    }
    return tokens.join(" ");
  });
  return lines.flatMap((line, index) =>
    kept[index] === "" ? [] : [{ ...line, text: kept[index] }],
  );
}

// A caption line and the seconds it runs from and to.
export type TimedLine = { start: number; end: number; text: string };

export type HeldTail<T extends TimedLine> = {
  // The lines to show now. The last may be the first part of a line.
  shown: T[];
  // The words that wait, as one line, or null when none wait.
  held: T | null;
  // True when the waiting words are the rest of a line shown in part.
  rest: boolean;
};

// Splits a piece's lines at `at`, the moment from which the next piece
// heard the audio too. Every word that may lie past it waits, however many
// lines that audio spans: lines that start after it wait whole, and a line
// that runs past it waits from the first word estimated to end after it.
// At least `minWords` words wait.
//
// A sentence is not cut in two on screen when that can be helped: when no
// more than `phraseSeconds` of an unfinished sentence would show before
// `at`, that sentence waits whole, so a line that runs past `at` is split
// after the last sentence it ends before `at`, or waits whole when it ends
// none. A sentence that has run longer than that shows its first words now.
export function holdTail<T extends TimedLine>(
  lines: readonly T[],
  at: number,
  minWords: number,
  phraseSeconds = 0,
): HeldTail<T> {
  const shown = [...lines];
  const held: T[] = [];
  let count = 0;
  while (shown.length > 0 && (shown[shown.length - 1] as T).start >= at) {
    const line = shown.pop() as T;
    held.unshift(line);
    count += countWords(line.text);
  }
  let rest = false;
  const last = shown.at(-1);
  if (last !== undefined && (last.end > at || count < minWords)) {
    let split = splitAtTime(last.text, last.start, last.end, at, Math.max(0, minWords - count));
    if (split.first !== "" && split.second !== "") {
      // The words after the last sentence the line ends before `at` are an
      // unfinished sentence, which runs from sentences.time to split.time.
      const sentences = splitAfterSentence(split.first, last.start, split.time);
      if (split.time - sentences.time <= phraseSeconds + 1e-9) {
        split =
          sentences.first === ""
            ? { first: "", second: last.text, time: last.start }
            : {
                first: sentences.first,
                second: [sentences.second, split.second].filter((part) => part !== "").join(" "),
                time: sentences.time,
              };
      }
    }
    if (split.second !== "") {
      shown.pop();
      if (split.first !== "") {
        shown.push({ ...last, end: split.time, text: split.first });
        rest = true;
      }
      held.unshift({ ...last, start: split.time, text: split.second });
    }
  }
  if (held.length === 0) return { shown, held: null, rest: false };
  return {
    shown,
    held: {
      ...held[0],
      end: (held[held.length - 1] as T).end,
      text: held.map((line) => line.text).join(" "),
    },
    rest,
  };
}
