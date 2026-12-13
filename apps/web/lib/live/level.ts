// Loudness of short frames of audio, and a smoothed 0 to 1 value of it for
// the voice meter and the gradient.

// Quieter than any real microphone; keeps the logarithm finite.
export const SILENCE_DB = -120;

// Mean power of samples[from, to).
export function framePower(samples: Float32Array, from = 0, to = samples.length): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
  return to > from ? sum / (to - from) : 0;
}

// Power as decibels against full scale (a full scale sine is about -3 dB).
export function powerToDb(power: number): number {
  return power > 0 ? Math.max(SILENCE_DB, 10 * Math.log10(power)) : SILENCE_DB;
}

// The meter shows how far the voice stands above the room: 0 at the room's
// own level, 1 at `RANGE_DB` above it. In a noisy hall the meter stays low
// until someone speaks, as it does in a quiet room.
const START_DB = 3;
const RANGE_DB = 30;

// How fast a meter follows, per 20 ms frame: the share of the gap to the
// new value it closes when the voice gets louder (attack) or quieter
// (release).
export type MeterSpeed = { attack: number; release: number };

// The voice meter: rises at once with a syllable and falls slowly enough
// not to flicker between syllables (about 30 ms up, 160 ms down).
export const METER_SPEED: MeterSpeed = { attack: 0.6, release: 0.12 };
// The glow of a living gradient: follows the voice over phrases rather
// than syllables (about 150 ms up, 650 ms down).
export const GLOW_SPEED: MeterSpeed = { attack: 0.12, release: 0.03 };

// The voice above the room, from 0 to 1, before smoothing.
export function aboveRoom(frameDb: number, roomDb: number): number {
  return Math.max(0, Math.min(1, (frameDb - roomDb - START_DB) / RANGE_DB));
}

export class LevelMeter {
  private readonly speed: MeterSpeed;
  private value = 0;
  private db = SILENCE_DB;

  constructor(speed: MeterSpeed = METER_SPEED) {
    this.speed = speed;
  }

  // Takes the level of one frame and the room level, returns the meter.
  update(frameDb: number, noiseFloorDb: number): number {
    this.db = frameDb;
    const target = aboveRoom(frameDb, noiseFloorDb);
    const rate = target > this.value ? this.speed.attack : this.speed.release;
    this.value += (target - this.value) * rate;
    if (this.value < 1e-4) this.value = 0;
    return this.value;
  }

  // Lets the meter fall to rest, for when audio stops arriving.
  reset(): void {
    this.value = 0;
    this.db = SILENCE_DB;
  }

  get level(): number {
    return this.value;
  }

  get levelDb(): number {
    return this.db;
  }
}
