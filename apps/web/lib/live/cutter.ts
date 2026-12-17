// Cuts a running stream of 16 kHz audio into phrases at the speaker's
// pauses, so each phrase can be captioned on its own.
//
// How it decides, frame by frame (20 ms):
//
// 1. The room level is the quietest twentieth of the last eight seconds.
// 2. A frame is speech when it stands 10 dB above the room, the same margin
//    the speech service uses. Speech starts when 3 of the last 5 frames are
//    speech, so a click does not start a phrase.
// 3. A phrase ends at a pause: 0.5 s without voice for a short phrase,
//    shrinking to 0.25 s for a phrase of 8 s or more, so long phrases are
//    cut at the next breath.
// 4. A phrase that reaches 12 s without such a pause is cut at its
//    quietest moment. That cut may fall inside a word, so the two pieces
//    share 1 s of audio on each side of it, which holds a word or a short
//    phrase whole on both sides, and merge.ts joins the words heard twice.
// 5. The first piece of a session comes sooner, so the first caption shows
//    within seconds: its pause shrinks to 0.25 s by 3 s instead of 8 s, and
//    it is cut as in 4 by 5 s instead of 12 s.
//
// Every cut at a pause lands inside the pause, after the speech and its
// quiet tail, so no word is split. Pieces after a pause never overlap the
// piece before. Audio between two phrases that held no speech is not sent.

import { framePower, powerToDb } from "@/lib/live/level";
import {
  DEFAULT_CUTTER_SETTINGS,
  FRAME_SAMPLES,
  FRAME_SECONDS,
  SAMPLE_RATE,
  pauseNeeded,
  type CutterSettings,
} from "@/lib/live/tuning";

export type CutReason = "pause" | "long" | "end";

export type Piece = {
  // Counts from 0 in the order pieces are cut.
  index: number;
  // Samples of the session, at 16 kHz, counted from the start of listening.
  start: number;
  end: number;
  // The first sample of the first loud frame and the end of the last one.
  speechStart: number;
  speechEnd: number;
  samples: Float32Array;
  reason: CutReason;
  // Audio at the start of this piece that the piece before also holds, and
  // audio at its end that the next piece will also hold. Both are 0 unless
  // a long phrase was cut without a pause.
  sharedBefore: number;
  sharedAfter: number;
  // Seconds of loud audio in the piece.
  speechSeconds: number;
};

export type FrameInfo = {
  index: number;
  // Loudness of this frame and of the room, in dB against full scale.
  db: number;
  floorDb: number;
  // A phrase is open: the speaker is talking or pausing inside a phrase.
  inPhrase: boolean;
};

export type CutterListener = {
  piece(piece: Piece): void;
  frame?(info: FrameInfo): void;
  // A phrase opened (true) or was cut (false), at a session sample.
  phrase?(open: boolean, at: number): void;
};

// The first half second has no room level to compare with. It is measured
// first, and only then judged, with the room level read from it. Someone
// who talks the moment they tap is still heard: speech has quiet gaps, and
// its loud parts stand well above them.
const WARMUP_FRAMES = 25;
// Loudness histogram resolution.
const BIN_DB = 0.5;
const LOWEST_DB = -120;
// A real microphone always hears some noise. Frames quieter than this are
// the system feeding zeros (the first moments after the microphone opens on
// an iPhone, or a muted microphone). They are never the room, and counting
// them would let room noise pass as speech for the next eight seconds.
const DIGITAL_SILENCE_DB = -100;
const BINS = Math.round(-LOWEST_DB / BIN_DB) + 1;

// The quietest share of a sliding window of frame levels.
class RoomLevel {
  private readonly counts = new Int32Array(BINS);
  private readonly ring: Int16Array;
  private head = 0;
  private size = 0;

  constructor(frames: number) {
    this.ring = new Int16Array(Math.max(1, frames));
  }

  get frames(): number {
    return this.size;
  }

  add(db: number): void {
    const bin = Math.max(0, Math.min(BINS - 1, Math.round((db - LOWEST_DB) / BIN_DB)));
    if (this.size === this.ring.length) {
      this.counts[this.ring[this.head]] -= 1;
    } else {
      this.size += 1;
    }
    this.ring[this.head] = bin;
    this.counts[bin] += 1;
    this.head = (this.head + 1) % this.ring.length;
  }

  percentile(share: number): number | null {
    if (this.size === 0) return null;
    const target = Math.max(1, Math.ceil(share * this.size));
    let seen = 0;
    for (let bin = 0; bin < BINS; bin += 1) {
      seen += this.counts[bin];
      if (seen >= target) return LOWEST_DB + bin * BIN_DB;
    }
    return LOWEST_DB + (BINS - 1) * BIN_DB;
  }
}

// Audio from session sample `base` onwards.
class SampleStore {
  private data = new Float32Array(SAMPLE_RATE * 4);
  private length = 0;
  base = 0;

  get end(): number {
    return this.base + this.length;
  }

  append(samples: Float32Array): void {
    if (this.length + samples.length > this.data.length) {
      const grown = new Float32Array(Math.max(this.data.length * 2, this.length + samples.length));
      grown.set(this.data.subarray(0, this.length));
      this.data = grown;
    }
    this.data.set(samples, this.length);
    this.length += samples.length;
  }

  view(from: number, to: number): Float32Array {
    return this.data.subarray(from - this.base, to - this.base);
  }

  copy(from: number, to: number): Float32Array {
    return this.data.slice(from - this.base, to - this.base);
  }

  dropBefore(index: number): void {
    const drop = Math.max(0, Math.min(this.length, index - this.base));
    if (drop === 0) return;
    this.data.copyWithin(0, drop, this.length);
    this.length -= drop;
    this.base += drop;
  }
}

type Phrase = {
  start: number;
  speechStartFrame: number;
  lastVoiceFrame: number;
  sharedBefore: number;
};

export class PhraseCutter {
  readonly settings: CutterSettings;
  private readonly listener: CutterListener;
  private readonly store = new SampleStore();
  private readonly room: RoomLevel;
  // Per frame, from `frameBase`: power, level and whether it was speech.
  private powers: number[] = [];
  private levels: number[] = [];
  private speech: boolean[] = [];
  private frameBase = 0;
  private framesDone = 0;
  private recentSpeech: boolean[] = [];
  private previousLoud = false;
  private phrase: Phrase | null = null;
  private lastEnd = 0;
  private nextIndex = 0;
  private lastFloorDb = LOWEST_DB;
  // The first half second has been judged.
  private warm = false;

  constructor(listener: CutterListener, settings: Partial<CutterSettings> = {}) {
    this.settings = { ...DEFAULT_CUTTER_SETTINGS, ...settings };
    this.listener = listener;
    this.room = new RoomLevel(Math.round(this.settings.noiseWindow / FRAME_SECONDS));
  }

  // Session samples received so far.
  get samplesSeen(): number {
    return this.store.end;
  }

  get inPhrase(): boolean {
    return this.phrase !== null;
  }

  // Where the open phrase starts, in session samples.
  get phraseStart(): number | null {
    return this.phrase?.start ?? null;
  }

  get noiseFloorDb(): number {
    return this.lastFloorDb;
  }

  push(samples: Float32Array): void {
    if (samples.length === 0) return;
    this.store.append(samples);
    while ((this.framesDone + 1) * FRAME_SAMPLES <= this.store.end) {
      this.processFrame(this.framesDone);
      this.framesDone += 1;
    }
    this.trim();
  }

  // The input has ended: cut the open phrase, with whatever audio is left.
  flush(): void {
    // Stopped within the first half second: judge what there is.
    if (!this.warm) this.judgeWarmup();
    const phrase = this.phrase;
    if (phrase === null) return;
    const end = this.store.end;
    this.emit(phrase, end, "end", 0);
    this.close(end);
    this.trim();
  }

  private processFrame(frame: number): void {
    const s = this.settings;
    const from = frame * FRAME_SAMPLES;
    const power = framePower(this.store.view(from, from + FRAME_SAMPLES));
    const db = powerToDb(power);
    this.powers.push(power);
    this.levels.push(db);
    this.speech.push(false);
    if (!this.warm) {
      if (db > DIGITAL_SILENCE_DB) this.room.add(db);
      this.lastFloorDb = this.room.percentile(s.noisePercentile) ?? db;
      this.listener.frame?.({ index: frame, db, floorDb: this.lastFloorDb, inPhrase: false });
      // Judge the first half second once the room level is known.
      if (frame + 1 >= WARMUP_FRAMES) this.judgeWarmup();
      return;
    }
    const estimate = this.room.percentile(s.noisePercentile) ?? db;
    if (db > DIGITAL_SILENCE_DB) this.room.add(db);
    this.lastFloorDb = estimate;
    this.judge(frame, db, estimate);
    this.listener.frame?.({ index: frame, db, floorDb: estimate, inPhrase: this.phrase !== null });
  }

  private judgeWarmup(): void {
    this.warm = true;
    for (let f = this.frameBase; f < this.frameBase + this.levels.length; f += 1) {
      this.judge(f, this.levels[f - this.frameBase], this.lastFloorDb);
    }
  }

  // Runs the speech and pause rules for one frame.
  private judge(frame: number, db: number, floorDb: number): void {
    const s = this.settings;
    const threshold = Math.max(floorDb + s.aboveNoiseDb, s.absoluteFloorDb);
    const isSpeech = db > threshold;
    const isLoud = db > threshold - s.releaseDb;
    this.speech[frame - this.frameBase] = isSpeech;
    this.recentSpeech.push(isSpeech);
    if (this.recentSpeech.length > s.onsetWindowFrames) this.recentSpeech.shift();

    if (this.phrase === null) {
      const count = this.recentSpeech.filter(Boolean).length;
      if (count >= s.onsetFrames) {
        const first = frame - this.recentSpeech.length + 1 + this.recentSpeech.indexOf(true);
        this.open(first, frame);
      }
    } else {
      // Two loud frames in a row are voice. A single one is a click.
      if (isLoud && this.previousLoud) this.phrase.lastVoiceFrame = frame;
      this.decide(frame);
    }
    this.previousLoud = isLoud;
  }

  private open(firstSpeechFrame: number, frame: number): void {
    const preRoll = Math.round(this.settings.preRoll * SAMPLE_RATE);
    const speechStart = firstSpeechFrame * FRAME_SAMPLES;
    const start = Math.max(this.store.base, this.lastEnd, speechStart - preRoll);
    this.phrase = {
      start,
      speechStartFrame: firstSpeechFrame,
      lastVoiceFrame: frame,
      sharedBefore: 0,
    };
    this.listener.phrase?.(true, speechStart);
  }

  private decide(frame: number): void {
    const phrase = this.phrase;
    if (phrase === null) return;
    const s = this.settings;
    const now = (frame + 1) * FRAME_SAMPLES;
    const length = (now - phrase.start) / SAMPLE_RATE;
    const pause = (frame - phrase.lastVoiceFrame) * FRAME_SECONDS;
    // The first piece of a session comes sooner (tuning.ts).
    const first = this.nextIndex === 0;
    const longest = first ? Math.min(s.firstMaxPiece, s.maxPiece) : s.maxPiece;
    if (pause >= pauseNeeded(length, s, first) - 1e-9) {
      const speechEnd = (phrase.lastVoiceFrame + 1) * FRAME_SAMPLES;
      const cut = Math.min(now, speechEnd + Math.round(Math.min(s.tail, pause) * SAMPLE_RATE));
      this.emit(phrase, cut, "pause", 0);
      this.close(cut);
    } else if (length >= longest) {
      this.cutLong(phrase, frame, longest);
    }
  }

  // Cuts a phrase that reached the longest piece at its quietest moment.
  private cutLong(phrase: Phrase, frame: number, longest: number): void {
    const s = this.settings;
    const shared = Math.round(s.overlap * SAMPLE_RATE);
    const sharedFrames = Math.ceil(shared / FRAME_SAMPLES);
    const startFrame = Math.ceil(phrase.start / FRAME_SAMPLES);
    const lowest = Math.max(
      startFrame + 1,
      startFrame + Math.ceil((longest * 0.5) / FRAME_SECONDS),
    );
    const highest = frame - sharedFrames;
    let best = highest;
    let bestPower = Infinity;
    for (let g = lowest; g <= highest; g += 1) {
      const average = (this.power(g - 1) + this.power(g) + this.power(g + 1)) / 3;
      if (average < bestPower) {
        bestPower = average;
        best = g;
      }
    }
    const cut = best * FRAME_SAMPLES + FRAME_SAMPLES / 2;
    this.emit(phrase, cut + shared, "long", 2 * shared);
    this.lastEnd = cut + shared;
    // The phrase goes on in a new piece that starts before the cut.
    this.phrase = {
      start: cut - shared,
      speechStartFrame: Math.floor((cut - shared) / FRAME_SAMPLES),
      lastVoiceFrame: phrase.lastVoiceFrame,
      sharedBefore: 2 * shared,
    };
  }

  private power(frame: number): number {
    return this.powers[frame - this.frameBase] ?? Infinity;
  }

  private emit(phrase: Phrase, end: number, reason: CutReason, sharedAfter: number): void {
    const s = this.settings;
    const firstFrame = Math.ceil(phrase.start / FRAME_SAMPLES);
    const lastFrame = Math.floor(end / FRAME_SAMPLES);
    let speechFrames = 0;
    for (let f = Math.max(firstFrame, this.frameBase); f < lastFrame; f += 1) {
      if (this.speech[f - this.frameBase]) speechFrames += 1;
    }
    const speechSeconds = speechFrames * FRAME_SECONDS;
    // A knock or a click is dropped. A piece that continues a long phrase
    // never is, because the piece before waits for it.
    if (speechSeconds < s.minSpeech && phrase.sharedBefore === 0 && reason !== "long") {
      return;
    }
    const piece: Piece = {
      index: this.nextIndex,
      start: phrase.start,
      end,
      speechStart: Math.max(phrase.start, phrase.speechStartFrame * FRAME_SAMPLES),
      speechEnd: Math.min(end, (phrase.lastVoiceFrame + 1) * FRAME_SAMPLES),
      samples: this.store.copy(phrase.start, end),
      reason,
      sharedBefore: phrase.sharedBefore,
      sharedAfter,
      speechSeconds,
    };
    this.nextIndex += 1;
    this.listener.piece(piece);
  }

  private close(end: number): void {
    this.lastEnd = Math.max(this.lastEnd, end);
    this.phrase = null;
    this.recentSpeech = [];
    this.listener.phrase?.(false, end);
  }

  // Forgets audio no later piece can use.
  private trim(): void {
    // The first half second is kept until it has been judged.
    if (!this.warm) return;
    const s = this.settings;
    let keepFrom: number;
    if (this.phrase !== null) {
      keepFrom = this.phrase.start;
    } else {
      // Enough for the pre-roll of a phrase that is about to be heard.
      const idle = Math.round(
        (s.preRoll + (s.onsetWindowFrames + 1) * FRAME_SECONDS) * SAMPLE_RATE,
      );
      keepFrom = Math.max(this.lastEnd, this.store.end - idle);
    }
    keepFrom = Math.min(keepFrom, this.store.end);
    this.store.dropBefore(keepFrom);
    const keepFrame = Math.max(this.frameBase, Math.floor(keepFrom / FRAME_SAMPLES) - 1);
    const dropFrames = Math.min(this.powers.length, keepFrame - this.frameBase);
    if (dropFrames > 0) {
      this.powers.splice(0, dropFrames);
      this.levels.splice(0, dropFrames);
      this.speech.splice(0, dropFrames);
      this.frameBase += dropFrames;
    }
  }
}
