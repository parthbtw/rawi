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
// Per 20 ms frame: rise fast so a syllable shows at once, fall slowly so
// the meter does not flicker between syllables.
const ATTACK = 0.6;
const RELEASE = 0.12;

export class LevelMeter {
  private value = 0;
  private db = SILENCE_DB;

  // Takes the level of one frame and the room level, returns the meter.
  update(frameDb: number, noiseFloorDb: number): number {
    this.db = frameDb;
    const target = Math.max(0, Math.min(1, (frameDb - noiseFloorDb - START_DB) / RANGE_DB));
    const rate = target > this.value ? ATTACK : RELEASE;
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
