// Turns microphone audio at the rate of the audio device (usually 48 kHz on
// a phone, 44.1 or 48 kHz on a laptop) into 16 kHz, piece by piece as it
// arrives.
//
// Sound above 8 kHz cannot exist at 16 kHz. Dropping samples without first
// removing it would fold it back as false sound below 8 kHz (aliasing), so
// the audio goes through a low-pass filter: a windowed sinc with a Blackman
// window, which keeps speech up to about 6.4 kHz untouched and removes
// everything above about 8.4 kHz by more than 70 dB.
//
// The filter is evaluated only where an output sample needs it. At 48 or
// 96 kHz every output sample sits exactly on an input sample. At 44.1 kHz
// most sit between two, so the filter is centred on the exact position:
// its shape is kept as a fine table (TABLE_STEPS points per input sample)
// and read between table points in a straight line, which is far more
// precise than drawing a straight line between filtered samples.

const CUTOFF_HZ = 7_400;
const TRANSITION_HZ = 2_000;
// Main lobe width of the Blackman window, in units of 1 / taps.
const BLACKMAN_WIDTH = 5.5;
// Points of the filter table per input sample.
const TABLE_STEPS = 128;

function sinc(x: number): number {
  if (x === 0) return 1;
  const a = Math.PI * x;
  return Math.sin(a) / a;
}

export interface LowPass {
  // The filter reaches this many input samples on each side of its centre.
  half: number;
  // The filter at an offset of j / TABLE_STEPS - half input samples from
  // its centre is table[j]. A few zeros follow the end, so reading one
  // point past it is safe.
  table: Float64Array;
  steps: number;
}

// The low-pass filter for `inputRate`. Null when the input has nothing above
// the output's limit to remove.
export function lowPassFilter(inputRate: number, outputRate: number): LowPass | null {
  if (inputRate <= outputRate) return null;
  const cutoff = Math.min(CUTOFF_HZ * (outputRate / 16_000), outputRate / 2) / inputRate;
  const transition = (TRANSITION_HZ * (outputRate / 16_000)) / inputRate;
  let count = Math.ceil(BLACKMAN_WIDTH / transition);
  if (count % 2 === 0) count += 1;
  const half = (count - 1) / 2;
  const points = 2 * half * TABLE_STEPS;
  const table = new Float64Array(points + 4);
  for (let j = 0; j <= points; j += 1) {
    const x = j / points;
    const window = 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
    const offset = j / TABLE_STEPS - half;
    table[j] = 2 * cutoff * sinc(2 * cutoff * offset) * window;
  }
  return { half, table, steps: TABLE_STEPS };
}

export class Resampler {
  readonly inputRate: number;
  readonly outputRate: number;
  private readonly step: number;
  private readonly filter: LowPass | null;
  // Input samples an output sample needs on each side of its position.
  private readonly reach: number;
  // Input samples still needed, starting at absolute input index `base`.
  private buffer: Float32Array;
  private length = 0;
  private base = 0;
  // Index of the next output sample.
  private produced = 0;
  // Input samples seen, including the zeros added by flush().
  private received = 0;

  constructor(inputRate: number, outputRate: number) {
    if (!(inputRate > 0) || !(outputRate > 0)) {
      throw new Error("Sample rates must be positive.");
    }
    this.inputRate = inputRate;
    this.outputRate = outputRate;
    this.step = inputRate / outputRate;
    this.filter = lowPassFilter(inputRate, outputRate);
    this.reach = this.filter ? this.filter.half : 1;
    this.buffer = new Float32Array(Math.max(4096, (this.reach + 2) * 4));
  }

  // Output samples made so far.
  get outputCount(): number {
    return this.produced;
  }

  // Feeds input samples and returns the output samples they complete.
  push(input: Float32Array): Float32Array {
    if (this.inputRate === this.outputRate) {
      this.received += input.length;
      this.produced += input.length;
      return input.slice();
    }
    this.append(input);
    return this.drain();
  }

  // Ends the stream: returns the output samples still held back, as if the
  // input went on in silence for as long as the filter looks ahead.
  flush(): Float32Array {
    if (this.inputRate === this.outputRate) return new Float32Array(0);
    // Every output sample whose position lies inside the real input.
    const last = Math.ceil(this.received / this.step);
    this.append(new Float32Array(this.reach + 2));
    return this.drain(last);
  }

  private append(input: Float32Array): void {
    if (this.length + input.length > this.buffer.length) {
      const grown = new Float32Array(Math.max(this.buffer.length * 2, this.length + input.length));
      grown.set(this.buffer.subarray(0, this.length));
      this.buffer = grown;
    }
    this.buffer.set(input, this.length);
    this.length += input.length;
    this.received += input.length;
  }

  // The input sample at absolute index `index`; silence before the stream.
  private sample(index: number): number {
    return index < this.base ? 0 : this.buffer[index - this.base];
  }

  // The output value at input position `position`, which may fall between
  // two input samples.
  private valueAt(position: number): number {
    const filter = this.filter;
    if (filter === null) {
      // Raising the rate: nothing to remove, draw a line between samples.
      const left = Math.floor(position);
      const fraction = position - left;
      const value = this.sample(left);
      return fraction > 0 ? value + (this.sample(left + 1) - value) * fraction : value;
    }
    const { half, table, steps } = filter;
    const first = Math.ceil(position - half);
    const last = Math.floor(position + half);
    const at = Math.max(0, (first - position + half) * steps);
    let point = Math.floor(at);
    const fraction = at - point;
    let sum = 0;
    let weight = 0;
    for (let index = first; index <= last; index += 1, point += steps) {
      const tap = table[point] + (table[point + 1] - table[point]) * fraction;
      weight += tap;
      sum += tap * this.sample(index);
    }
    // Dividing by the taps' own sum keeps the gain at exactly 1 wherever
    // the position falls.
    return sum / weight;
  }

  private drain(limit = Infinity): Float32Array {
    const out: number[] = [];
    const end = this.base + this.length;
    while (this.produced < limit) {
      const position = this.produced * this.step;
      if (Math.floor(position + this.reach) >= end) break;
      out.push(this.valueAt(position));
      this.produced += 1;
    }
    // Forget input no later output sample needs.
    const keepFrom = Math.ceil(this.produced * this.step - this.reach);
    const drop = Math.max(0, Math.min(this.length, keepFrom - this.base));
    if (drop > 0) {
      this.buffer.copyWithin(0, drop, this.length);
      this.length -= drop;
      this.base += drop;
    }
    return Float32Array.from(out);
  }
}
