// Made-up audio for the live engine tests: steady room noise, and "speech"
// that has the loudness pattern of speech (syllables about 4.5 a second,
// each falling about 15 to 20 dB between them, no pause) but no words.

export type Part =
  | { kind: "room"; seconds: number }
  | { kind: "speech"; seconds: number; gain?: number }
  // A short dip to the room level inside speech, like the gap between
  // two words.
  | { kind: "dip"; seconds: number };

// A small seeded random number generator, so every run hears the same audio.
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ROOM = 0.001; // about -60 dB
export const VOICE = 0.08; // about -22 dB

// `room` is the level of the room noise, as a share of full scale.
export function build(parts: Part[], sampleRate = 16000, seed = 1, room = ROOM): Float32Array {
  const next = random(seed);
  const total = parts.reduce((sum, part) => sum + Math.round(part.seconds * sampleRate), 0);
  const out = new Float32Array(total);
  let at = 0;
  let speechTime = 0;
  for (const part of parts) {
    const count = Math.round(part.seconds * sampleRate);
    for (let i = 0; i < count; i += 1) {
      const noise = (next() * 2 - 1) * Math.sqrt(3);
      let value = noise * room;
      if (part.kind === "speech") {
        const t = speechTime + i / sampleRate;
        const envelope = 0.05 + 0.95 * Math.abs(Math.sin(Math.PI * 4.5 * t));
        value += noise * VOICE * (part.gain ?? 1) * envelope;
      }
      out[at + i] = value;
    }
    if (part.kind === "speech") speechTime += part.seconds;
    at += count;
  }
  return out;
}

// Seconds where each part starts and ends.
export function spans(parts: Part[]): { kind: Part["kind"]; start: number; end: number }[] {
  let at = 0;
  return parts.map((part) => {
    const span = { kind: part.kind, start: at, end: at + part.seconds };
    at += part.seconds;
    return span;
  });
}

export function sine(seconds: number, hz: number, sampleRate: number, amplitude = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  }
  return out;
}

// Feeds `samples` to `push` in chunks of `size`.
export function inChunks(samples: Float32Array, size: number, push: (chunk: Float32Array) => void) {
  for (let i = 0; i < samples.length; i += size) push(samples.slice(i, i + size));
}

export function rms(samples: Float32Array, from = 0, to = samples.length): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, to - from));
}
