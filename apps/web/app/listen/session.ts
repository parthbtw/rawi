// What the Listen screen keeps for one listening session: the reveal plan
// of its lines, the English for them, and which lines it has already
// passed to the Word passport. A new session (Start again) gets a new one,
// because the engine numbers lines from 0 again.

import {
  CaptionReveal,
  type LiveLine,
  type MissedPhrase,
  type RevealTiming,
} from "@/lib/live";
import { type SendBatch, TranslationQueue } from "./translation";
import { type CaptionWord, captionParts } from "./words";

export class ListenSession {
  readonly reveal: CaptionReveal;
  readonly translations: TranslationQueue;
  // Lines already passed to the passport and the translation queue.
  private readonly seen = new Set<number>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  // New passport words still on their way to the icon. The counter leaves
  // them out until they land, so it rolls as each one arrives.
  private flights = 0;
  private readonly flightListeners = new Set<() => void>();

  constructor(
    readonly id: number,
    options: { onChange: () => void; send?: SendBatch; reveal?: Partial<RevealTiming> },
  ) {
    this.reveal = new CaptionReveal(options.reveal);
    this.translations = new TranslationQueue({ onChange: options.onChange, send: options.send });
  }

  // Lines not handled yet, oldest first, each given once.
  fresh(lines: readonly LiveLine[]): LiveLine[] {
    const out: LiveLine[] = [];
    for (const line of lines) {
      if (this.seen.has(line.id)) continue;
      this.seen.add(line.id);
      out.push(line);
    }
    return out;
  }

  // For useSyncExternalStore.
  readonly subscribeFlights = (listener: () => void): (() => void) => {
    this.flightListeners.add(listener);
    return () => {
      this.flightListeners.delete(listener);
    };
  };

  readonly getFlights = (): number => this.flights;

  addFlights(count: number): void {
    this.flights = Math.max(0, this.flights + count);
    for (const listener of this.flightListeners) listener();
  }

  later(run: () => void, ms: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, Math.max(0, ms));
    this.timers.add(timer);
  }

  dispose(): void {
    this.translations.dispose();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }
}

// The words of a line with its heritage words marked. Lines never change,
// so each is split once.
const partsCache = new WeakMap<LiveLine, CaptionWord[]>();

export function partsOf(line: LiveLine): CaptionWord[] {
  let parts = partsCache.get(line);
  if (parts === undefined) {
    parts = captionParts(line.text);
    partsCache.set(line, parts);
  }
  return parts;
}

export type ListenItem =
  | { kind: "line"; key: string; line: LiveLine }
  | { kind: "missed"; key: string; missed: MissedPhrase };

// Lines and missed phrases in the order they appeared. The engine gives
// results in piece order, so sorting by piece never moves an item already
// shown: a new item always goes after the others.
export function listenItems(
  lines: readonly LiveLine[],
  missed: readonly MissedPhrase[],
): ListenItem[] {
  const items: (ListenItem & { piece: number; order: number })[] = [
    ...lines.map((line, order) => ({
      kind: "line" as const,
      key: `line-${line.id}`,
      line,
      piece: line.piece,
      order,
    })),
    ...missed.map((phrase, order) => ({
      kind: "missed" as const,
      key: `missed-${phrase.piece}`,
      missed: phrase,
      piece: phrase.piece,
      order: lines.length + order,
    })),
  ];
  items.sort((a, b) => a.piece - b.piece || a.order - b.order);
  return items.map((item) =>
    item.kind === "line"
      ? { kind: "line", key: item.key, line: item.line }
      : { kind: "missed", key: item.key, missed: item.missed },
  );
}

// Lines of English to keep free under an Arabic line until its English
// arrives, so lines below never move when it does. English runs about a
// third longer than the Arabic it comes from.
export function englishReserve(text: string, charsPerLine: number): number {
  const estimate = Math.ceil((text.trim().length * 1.35) / Math.max(10, charsPerLine));
  return Math.min(4, Math.max(1, estimate));
}

// The Backdrop maps loudness itself (as the mark does); the engine's glow
// is already measured against the room and smoothed. This turns the glow
// back into the loudness that maps to the same brightness.
export function glowAsRms(glow: number, floorDb = -55, ceilingDb = -12): number {
  if (!(glow > 0)) return 0;
  const level = Math.min(1, glow);
  return 10 ** ((floorDb + level * (ceilingDb - floorDb)) / 20);
}
