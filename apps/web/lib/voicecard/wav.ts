// Reads and writes the WAV files of Voice cards.
//
// A card's audio is a WAV file with 16 bit PCM samples. The card recorder
// writes it mono at 16000 samples per second, the format the speech service
// takes. The reader also accepts stereo and other rates, so a wrong file is
// refused with a clear reason instead of a parse error.

export class WavError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WavError";
  }
}

export type WavAudio = {
  sampleRate: number;
  channels: number;
  // One value per sample frame. Stereo is mixed down by averaging the two
  // channels and rounding down, so the result is the same everywhere.
  samples: Int16Array;
};

const WAVE_FORMAT_PCM = 1;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

function ascii(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

export function parseWav(bytes: Uint8Array): WavAudio {
  if (bytes.length < 12 || ascii(bytes, 0) !== "RIFF" || ascii(bytes, 8) !== "WAVE") {
    throw new WavError("The file is not a WAV file.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let format: { channels: number; sampleRate: number; blockAlign: number } | null = null;
  let data: { offset: number; length: number } | null = null;

  // Chunks follow the 12 byte header. Unknown chunks, such as metadata that
  // some tools add, are skipped. A chunk of odd length has one pad byte.
  let offset = 12;
  while (offset + 8 <= bytes.length && data === null) {
    const id = ascii(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.length) {
        throw new WavError("The WAV format chunk is too short.");
      }
      let audioFormat = view.getUint16(body, true);
      if (audioFormat === WAVE_FORMAT_EXTENSIBLE) {
        if (size < 40 || body + 26 > bytes.length) {
          throw new WavError("The WAV format chunk is too short.");
        }
        audioFormat = view.getUint16(body + 24, true);
      }
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const blockAlign = view.getUint16(body + 12, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if (audioFormat !== WAVE_FORMAT_PCM) {
        throw new WavError("The WAV file must hold plain PCM samples.");
      }
      if (bitsPerSample !== 16) {
        throw new WavError("The WAV file must hold 16 bit samples.");
      }
      if (channels !== 1 && channels !== 2) {
        throw new WavError("The WAV file must be mono or stereo.");
      }
      if (blockAlign !== channels * 2) {
        throw new WavError("The WAV format chunk is not consistent.");
      }
      if (sampleRate < 8000 || sampleRate > 48000) {
        throw new WavError("The WAV sample rate must be between 8000 and 48000.");
      }
      format = { channels, sampleRate, blockAlign };
    } else if (id === "data") {
      if (format === null) {
        throw new WavError("The WAV data comes before its format.");
      }
      // Some writers leave the size at 0 or at its largest value while
      // they record. The bytes that are really there count.
      const available = bytes.length - body;
      const length = size === 0 || size > available ? available : size;
      data = { offset: body, length: length - (length % format.blockAlign) };
    }
    offset = body + size + (size % 2);
  }

  if (format === null) throw new WavError("The WAV file has no format chunk.");
  if (data === null) throw new WavError("The WAV file has no data chunk.");

  const frames = data.length / format.blockAlign;
  const samples = new Int16Array(frames);
  if (format.channels === 1) {
    for (let i = 0; i < frames; i++) {
      samples[i] = view.getInt16(data.offset + i * 2, true);
    }
  } else {
    for (let i = 0; i < frames; i++) {
      const left = view.getInt16(data.offset + i * 4, true);
      const right = view.getInt16(data.offset + i * 4 + 2, true);
      samples[i] = (left + right) >> 1;
    }
  }
  return { sampleRate: format.sampleRate, channels: format.channels, samples };
}

// Writes mono 16 bit PCM samples as a WAV file with the plain 44 byte header.
export function encodeWav(samples: Int16Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, WAVE_FORMAT_PCM, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, samples[i], true);
  }
  return bytes;
}

// Turns samples from the Web Audio API (numbers from -1 to 1) into 16 bit
// integers: clipped, scaled by 32767 and rounded to the nearest whole
// number. The card recorder itself uploads the WAV the live captions engine
// writes, and both the live pattern and the published one are woven from
// that file's integers, so they always match.
export function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i];
    const clipped = value > 1 ? 1 : value < -1 ? -1 : Number.isNaN(value) ? 0 : value;
    out[i] = Math.round(clipped * 32767);
  }
  return out;
}

export function wavDurationSeconds(audio: WavAudio): number {
  return audio.samples.length / audio.sampleRate;
}
