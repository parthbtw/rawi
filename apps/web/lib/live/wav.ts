// 16 bit PCM WAV files in memory, the format the engine sends to
// POST /transcribe (accepted as audio/wav by docs/contract.md).

export const WAV_HEADER_BYTES = 44;

// Float samples in [-1, 1] to 16 bit integers. Values outside are clipped.
export function toInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    out[i] = Math.round(value < 0 ? value * 32768 : value * 32767);
  }
  return out;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

// A mono WAV file holding `samples` (16 bit integers) at `sampleRate`.
export function encodeWav(samples: Int16Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(WAV_HEADER_BYTES + i * 2, samples[i], true);
  }
  return buffer;
}

// The same file as a Blob typed for the speech service.
export function wavBlob(samples: Int16Array | Float32Array, sampleRate: number): Blob {
  const pcm = samples instanceof Int16Array ? samples : toInt16(samples);
  return new Blob([encodeWav(pcm, sampleRate)], { type: "audio/wav" });
}
