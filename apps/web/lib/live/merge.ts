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
// When no word agrees, the shared audio is split at the cut instead: each
// caption loses the words it holds past the cut, estimated from its pace.

import { normalise } from "@/lib/arabic/normalise";

// How many words at the edge of each caption are compared.
const EDGE_WORDS = 8;
// Two forms of a word agree when this share of their letters line up.
const SIMILAR = 0.75;
// Words shorter than this (after normalising) must match exactly.
const SHORT_WORD = 4;
// The shared audio holds two or three words. A run of agreeing words with
// more words than this between it and the cut is a chance match elsewhere
// in the captions, not the shared audio.
const MAX_DISTANCE = 6;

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
  // The caption that ends with the shared audio, and how long the audio it
  // covers lasts, in seconds.
  before: string;
  beforeSeconds: number;
  // The caption that starts with the shared audio, and its length.
  after: string;
  afterSeconds: number;
  // Seconds of shared audio on each side of the cut.
  sharedSeconds: number;
};

export type MergeResult = {
  before: string;
  after: string;
  // How the two were joined: on agreeing words, or by time.
  method: "words" | "time" | "none";
};

export function mergeShared(input: MergeInput): MergeResult {
  const a = words(input.before);
  const b = words(input.after);
  if (a.length === 0 || b.length === 0) {
    return { before: input.before.trim(), after: input.after.trim(), method: "none" };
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

  // No word agrees: drop from each side the words that lie past the cut.
  const dropA = estimateWords(a.length, input.beforeSeconds, input.sharedSeconds);
  const dropB = estimateWords(b.length, input.afterSeconds, input.sharedSeconds);
  return {
    before: a.slice(0, Math.max(0, a.length - dropA)).map((w) => w.text).join(" "),
    after: b.slice(Math.min(b.length, dropB)).map((w) => w.text).join(" "),
    method: "time",
  };
}

// Words a caption of `count` words over `seconds` holds in `span` seconds.
function estimateWords(count: number, seconds: number, span: number): number {
  if (seconds <= 0 || count <= 1) return 0;
  return Math.min(count - 1, Math.round((count / seconds) * span));
}

export type TimeSplit = {
  // The words estimated to end by the moment, and the words after them.
  first: string;
  second: string;
  // Estimated end of the first part: the line's start when it is empty.
  time: number;
};

// Splits a caption line that runs from `start` to `end` (seconds) at the
// moment `at`. The service gives no word times, so each word is placed by
// its share of the line's letters, plus one for the gap after it. At least
// `keepLast` words stay in the second part.
export function splitAtTime(
  text: string,
  start: number,
  end: number,
  at: number,
  keepLast = 1,
): TimeSplit {
  const list = words(text);
  const weights = list.map((word) => Math.max(1, word.key.length) + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0, end - start);
  let count = 0;
  let time = start;
  let sum = 0;
  for (let i = 0; i < list.length - keepLast; i += 1) {
    sum += weights[i];
    const wordEnd = start + (span * sum) / total;
    if (wordEnd > at + 1e-9) break;
    count = i + 1;
    time = wordEnd;
  }
  return {
    first: list.slice(0, count).map((w) => w.text).join(" "),
    second: list.slice(count).map((w) => w.text).join(" "),
    time,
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
export function holdTail<T extends TimedLine>(
  lines: readonly T[],
  at: number,
  minWords: number,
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
    const split = splitAtTime(last.text, last.start, last.end, at, Math.max(0, minWords - count));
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
