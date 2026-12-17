import { describe, expect, it } from "vitest";
import { PhraseCutter, type Piece } from "@/lib/live/cutter";
import { type CutterSettings, DEFAULT_CUTTER_SETTINGS, pauseNeeded, SAMPLE_RATE } from "@/lib/live/tuning";
import { build, inChunks, random, spans, type Part } from "./audio";

function cut(audio: Float32Array, chunk = 320, settings: Partial<CutterSettings> = {}): Piece[] {
  const pieces: Piece[] = [];
  const cutter = new PhraseCutter({ piece: (piece) => pieces.push(piece) }, settings);
  inChunks(audio, chunk, (part) => cutter.push(part));
  cutter.flush();
  return pieces;
}

// The first piece of a session has its own, quicker rules (tested at the
// end). With these settings it follows the rules of every later piece.
const LATER_RULES: Partial<CutterSettings> = { firstShrinkFrom: 3, firstShrinkUntil: 8, firstMaxPiece: 12 };

const seconds = (samples: number) => samples / SAMPLE_RATE;

// Steady noise at each level in turn (dB against full scale, as RMS).
function steady(parts: { db: number; seconds: number }[], seed = 3): Float32Array {
  const next = random(seed);
  const total = parts.reduce((sum, part) => sum + Math.round(part.seconds * SAMPLE_RATE), 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const part of parts) {
    const amplitude = 10 ** (part.db / 20) * Math.sqrt(3);
    const count = Math.round(part.seconds * SAMPLE_RATE);
    for (let i = 0; i < count; i += 1) out[at + i] = (next() * 2 - 1) * amplitude;
    at += count;
  }
  return out;
}

// Every piece holds exactly the audio of its span of the session.
function expectExactAudio(audio: Float32Array, pieces: Piece[]) {
  for (const piece of pieces) {
    expect(piece.samples.length).toBe(piece.end - piece.start);
    expect(Array.from(piece.samples.subarray(0, 50))).toEqual(
      Array.from(audio.subarray(piece.start, piece.start + 50)),
    );
    expect(piece.samples[piece.samples.length - 1]).toBe(audio[piece.end - 1]);
  }
}

describe("PhraseCutter", () => {
  it("cuts two phrases at the pause between them, inside the pause", () => {
    const parts: Part[] = [
      { kind: "room", seconds: 1 },
      { kind: "speech", seconds: 2 },
      { kind: "room", seconds: 1 },
      { kind: "speech", seconds: 1.5 },
      { kind: "room", seconds: 1 },
    ];
    const audio = build(parts);
    const pieces = cut(audio);
    expect(pieces.map((piece) => piece.reason)).toEqual(["pause", "pause"]);
    const speech = spans(parts).filter((span) => span.kind === "speech");
    pieces.forEach((piece, i) => {
      // The whole phrase is in the piece, with a little room on each side.
      expect(seconds(piece.start)).toBeLessThanOrEqual(speech[i].start);
      expect(seconds(piece.end)).toBeGreaterThanOrEqual(speech[i].end);
      expect(seconds(piece.speechStart)).toBeCloseTo(speech[i].start, 1);
      expect(seconds(piece.speechEnd)).toBeCloseTo(speech[i].end, 1);
      // ...and the cut is inside the pause, not in the next phrase.
      expect(seconds(piece.end)).toBeLessThan(speech[i].end + 0.5);
      expect(piece.sharedBefore).toBe(0);
      expect(piece.sharedAfter).toBe(0);
    });
    expect(pieces[1].start).toBeGreaterThanOrEqual(pieces[0].end);
    expect(pieces.map((piece) => piece.index)).toEqual([0, 1]);
    expectExactAudio(audio, pieces);
  });

  it("does not cut at the short gap between two words", () => {
    const pieces = cut(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 0.25 },
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(pieces).toHaveLength(1);
  });

  it("cuts a long phrase at a shorter pause than a short one", () => {
    const gap = { kind: "room", seconds: 0.4 } as const;
    const short = cut(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1.5 },
        gap,
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 1 },
      ]),
      320,
      LATER_RULES,
    );
    expect(short).toHaveLength(1);
    const long = cut(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 9 },
        gap,
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 1 },
      ]),
      320,
      LATER_RULES,
    );
    expect(long.map((piece) => piece.reason)).toEqual(["pause", "pause"]);
    expect(seconds(long[0].end)).toBeLessThanOrEqual(10.4);
  });

  it("cuts a phrase with no pause at 12 seconds, at its quietest moment, with shared audio", () => {
    const parts: Part[] = [
      { kind: "room", seconds: 1 },
      { kind: "speech", seconds: 8 },
      { kind: "dip", seconds: 0.08 },
      { kind: "speech", seconds: 8 },
      { kind: "room", seconds: 1 },
    ];
    const audio = build(parts);
    const pieces = cut(audio, 320, LATER_RULES);
    expect(pieces.map((piece) => piece.reason)).toEqual(["long", "pause"]);
    const [first, second] = pieces;
    const shared = DEFAULT_CUTTER_SETTINGS.overlap * SAMPLE_RATE;
    const cutAt = first.end - shared;
    // The cut is in the dip, the quietest moment between 6.7 and 11.7 s
    // (half the longest piece in, and the shared second before 12.7 s).
    expect(seconds(cutAt)).toBeGreaterThanOrEqual(9);
    expect(seconds(cutAt)).toBeLessThanOrEqual(9.08);
    // Never longer than the longest piece.
    expect(seconds(first.end - first.start)).toBeLessThanOrEqual(12);
    // Both pieces hold the same 2 s around the cut.
    expect(first.sharedAfter).toBe(2 * shared);
    expect(second.sharedBefore).toBe(2 * shared);
    expect(second.start).toBe(first.end - 2 * shared);
    expect(Array.from(first.samples.subarray(first.samples.length - 2 * shared))).toEqual(
      Array.from(second.samples.subarray(0, 2 * shared)),
    );
    expect(seconds(second.end)).toBeGreaterThanOrEqual(17.08);
    expectExactAudio(audio, pieces);
  });

  it("never sends a piece longer than the longest piece, however long the talk", () => {
    const pieces = cut(
      build([
        { kind: "room", seconds: 0.5 },
        { kind: "speech", seconds: 40 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(pieces.length).toBeGreaterThanOrEqual(4);
    for (const piece of pieces) {
      expect(seconds(piece.end - piece.start)).toBeLessThanOrEqual(12.6);
    }
    // Each piece starts where the one before shares its end.
    for (let i = 1; i < pieces.length; i += 1) {
      expect(pieces[i].start).toBe(pieces[i - 1].end - pieces[i].sharedBefore);
    }
  });

  it("drops a click and a knock shorter than the shortest word", () => {
    expect(
      cut(
        build([
          { kind: "room", seconds: 1 },
          { kind: "speech", seconds: 0.03, gain: 4 },
          { kind: "room", seconds: 1 },
          { kind: "speech", seconds: 0.12, gain: 2 },
          { kind: "room", seconds: 1 },
        ]),
      ),
    ).toEqual([]);
  });

  it("sends nothing for a room without speech", () => {
    expect(cut(build([{ kind: "room", seconds: 20 }]))).toEqual([]);
    expect(cut(build([{ kind: "room", seconds: 20 }], SAMPLE_RATE, 3, 0.02))).toEqual([]);
  });

  it("hears someone who talks the moment listening starts", () => {
    // Starts in the loudest part of a syllable, with no room level yet.
    const loudStart = Math.round((1 / 9) * SAMPLE_RATE);
    const pieces = cut(
      build([
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 1 },
      ]).subarray(loudStart),
    );
    expect(pieces).toHaveLength(1);
    expect(pieces[0].start).toBe(0);
    expect(seconds(pieces[0].speechStart)).toBeLessThan(0.1);
  });

  it("hears a quiet speaker in a quiet room", () => {
    const pieces = cut(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 2, gain: 0.12 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(pieces).toHaveLength(1);
  });

  it("is not fooled by the zeros a microphone sends while it starts", () => {
    const zeros = new Float32Array(0.4 * SAMPLE_RATE);
    // A noisy room at about -40 dB, then speech over it.
    const rest = build(
      [
        { kind: "room", seconds: 3 },
        { kind: "speech", seconds: 1.5 },
        { kind: "room", seconds: 2 },
      ],
      SAMPLE_RATE,
      5,
      0.01,
    );
    const audio = new Float32Array(zeros.length + rest.length);
    audio.set(rest, zeros.length);
    const pieces = cut(audio);
    expect(pieces).toHaveLength(1);
    expect(seconds(pieces[0].speechStart)).toBeCloseTo(3.4, 1);
  });

  it("gives the same pieces whatever the chunk size", () => {
    const audio = build([
      { kind: "room", seconds: 1 },
      { kind: "speech", seconds: 2 },
      { kind: "room", seconds: 0.8 },
      { kind: "speech", seconds: 13 },
      { kind: "room", seconds: 1 },
    ]);
    const shape = (pieces: Piece[]) =>
      pieces.map((piece) => [piece.start, piece.end, piece.reason, piece.sharedBefore]);
    const expected = shape(cut(audio, 320));
    for (const chunk of [128, 441, 4_096, 16_000]) {
      expect(shape(cut(audio, chunk))).toEqual(expected);
    }
  });

  it("cuts the open phrase when the input ends", () => {
    const pieces = cut(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1.5 },
      ]),
    );
    expect(pieces).toHaveLength(1);
    expect(pieces[0].reason).toBe("end");
    expect(seconds(pieces[0].end)).toBeCloseTo(2.5, 5);
  });

  it("tells when a phrase opens and closes, and reports every frame", () => {
    const events: [boolean, number][] = [];
    let frames = 0;
    let lastFloor = 0;
    const cutter = new PhraseCutter({
      piece: () => {},
      phrase: (open, at) => events.push([open, seconds(at)]),
      frame: (info) => {
        frames += 1;
        lastFloor = info.floorDb;
      },
    });
    cutter.push(
      build([
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 1 },
        { kind: "room", seconds: 1 },
      ]),
    );
    expect(frames).toBe(150);
    expect(lastFloor).toBeLessThan(-55);
    expect(events).toHaveLength(2);
    expect(events[0][0]).toBe(true);
    expect(events[0][1]).toBeCloseTo(1, 1);
    expect(events[1][0]).toBe(false);
    expect(events[1][1]).toBeGreaterThan(2);
    expect(cutter.inPhrase).toBe(false);
  });
  it("takes a sound for speech only 10 dB over the room, the margin the service uses", () => {
    // 8 dB over the room is the room getting louder, not a voice...
    expect(
      cut(steady([{ db: -50, seconds: 2 }, { db: -42, seconds: 2 }, { db: -50, seconds: 2 }])),
    ).toEqual([]);
    // ...and 12 dB over it is.
    expect(
      cut(steady([{ db: -50, seconds: 2 }, { db: -38, seconds: 2 }, { db: -50, seconds: 2 }])),
    ).toHaveLength(1);
  });

  it("never takes a sound under -55 dB for speech, however quiet the room", () => {
    // 30 dB over a very quiet room, but under the floor the service uses...
    expect(
      cut(steady([{ db: -90, seconds: 2 }, { db: -60, seconds: 2 }, { db: -90, seconds: 2 }])),
    ).toEqual([]);
    // ...and just over it.
    expect(
      cut(steady([{ db: -90, seconds: 2 }, { db: -52, seconds: 2 }, { db: -90, seconds: 2 }])),
    ).toHaveLength(1);
  });
  describe("the first piece of a session", () => {
    it("is sent within 5 seconds when the speaker never pauses, cut at its quietest moment", () => {
      const parts: Part[] = [
        { kind: "room", seconds: 1 },
        { kind: "speech", seconds: 3 },
        { kind: "dip", seconds: 0.08 },
        { kind: "speech", seconds: 9 },
        { kind: "room", seconds: 1 },
      ];
      const audio = build(parts);
      const pieces: Piece[] = [];
      const sentAt: number[] = [];
      const cutter = new PhraseCutter({
        piece: (piece) => {
          pieces.push(piece);
          sentAt.push(seconds(cutter.samplesSeen));
        },
      });
      inChunks(audio, 320, (part) => cutter.push(part));
      cutter.flush();
      expect(pieces.map((piece) => piece.reason)).toEqual(["long", "pause"]);
      const [first, second] = pieces;
      const shared = DEFAULT_CUTTER_SETTINGS.overlap * SAMPLE_RATE;
      // The speaker starts at 1 s; the first piece leaves 5 s after its
      // start (0.3 s of audio before the speech), not after 12 s.
      expect(sentAt[0]).toBeLessThanOrEqual(1 - 0.3 + 5 + 0.05);
      expect(seconds(first.end - first.start)).toBeLessThanOrEqual(5);
      // The cut is in the dip, the quietest moment between 2.5 s into the
      // piece and the shared second before it leaves.
      expect(seconds(first.end - shared)).toBeGreaterThanOrEqual(4);
      expect(seconds(first.end - shared)).toBeLessThanOrEqual(4.08);
      // Both pieces hold the same audio around the cut, as for any long cut.
      expect(first.sharedAfter).toBe(2 * shared);
      expect(second.sharedBefore).toBe(2 * shared);
      expect(second.start).toBe(first.end - 2 * shared);
      // The rest follows the rules of every later piece: one piece to the pause.
      expect(seconds(second.end)).toBeGreaterThanOrEqual(13.08);
      expectExactAudio(audio, pieces);
    });

    it("ends at a shorter pause than later phrases", () => {
      // The same sentence twice: a 0.4 s pause after 2 s ends the first
      // phrase of the session, but not a later one.
      const sentence: Part[] = [
        { kind: "speech", seconds: 2 },
        { kind: "room", seconds: 0.4 },
        { kind: "speech", seconds: 1.5 },
      ];
      const audio = build([
        { kind: "room", seconds: 1 },
        ...sentence,
        { kind: "room", seconds: 1.5 },
        ...sentence,
        { kind: "room", seconds: 1 },
      ]);
      const pieces = cut(audio);
      expect(pieces.map((piece) => piece.reason)).toEqual(["pause", "pause", "pause"]);
      // The first phrase is cut inside its pause, after the first 2 s.
      expect(seconds(pieces[0].end)).toBeGreaterThanOrEqual(3);
      expect(seconds(pieces[0].end)).toBeLessThanOrEqual(3.4);
      // The later sentence stays whole.
      expect(seconds(pieces[2].end - pieces[2].start)).toBeGreaterThan(3.9);
    });

    it("still keeps a first word and a short gap together", () => {
      // Within its first second a phrase needs the full half second pause.
      const pieces = cut(
        build([
          { kind: "room", seconds: 1 },
          { kind: "speech", seconds: 0.6 },
          { kind: "room", seconds: 0.3 },
          { kind: "speech", seconds: 1.5 },
          { kind: "room", seconds: 1 },
        ]),
      );
      expect(pieces).toHaveLength(1);
    });

    it("needs a pause shrinking from 0.5 s at 1 s to 0.25 s at 3 s; later phrases from 3 s to 8 s", () => {
      const s = DEFAULT_CUTTER_SETTINGS;
      expect(pauseNeeded(1, s, true)).toBe(0.5);
      expect(pauseNeeded(2, s, true)).toBeCloseTo(0.375, 5);
      expect(pauseNeeded(3, s, true)).toBe(0.25);
      expect(pauseNeeded(3, s)).toBe(0.5);
      expect(pauseNeeded(8, s)).toBe(0.25);
      expect(s.firstMaxPiece).toBe(5);
      expect(s.maxPiece).toBe(12);
    });
  });
});
