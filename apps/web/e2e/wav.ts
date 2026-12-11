// Small helpers that build WAV files in memory, so the browser tests never
// need an audio file in git.

export type Pcm = {
  sampleRate: number;
  channels: number;
  // 16 bit signed samples, interleaved when there is more than one channel.
  samples: Int16Array;
};

export function encodeWav({ sampleRate, channels, samples }: Pcm): Buffer {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * 2, 28);
  buffer.writeUInt16LE(channels * 2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  Buffer.from(samples.buffer, samples.byteOffset, dataBytes).copy(buffer, 44);
  return buffer;
}

// Reads a 16 bit PCM WAV file. Other kinds of WAV are refused.
export function decodeWav(file: Buffer): Pcm {
  if (file.toString("ascii", 0, 4) !== "RIFF" || file.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a WAV file");
  }
  let offset = 12;
  let format: { channels: number; sampleRate: number } | null = null;
  while (offset + 8 <= file.length) {
    const id = file.toString("ascii", offset, offset + 4);
    const size = file.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      const kind = file.readUInt16LE(body);
      const bits = file.readUInt16LE(body + 14);
      // 1 is PCM. 0xfffe is the extensible form, which also carries PCM here.
      if ((kind !== 1 && kind !== 0xfffe) || bits !== 16) {
        throw new Error("only 16 bit PCM WAV is supported");
      }
      format = {
        channels: file.readUInt16LE(body + 2),
        sampleRate: file.readUInt32LE(body + 4),
      };
    } else if (id === "data") {
      if (format === null) throw new Error("WAV data came before its format");
      const end = Math.min(body + size, file.length);
      const count = Math.floor((end - body) / 2);
      const samples = new Int16Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = file.readInt16LE(body + i * 2);
      return { ...format, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("WAV file has no data");
}

// A quiet tone. The stub speech service only measures how long a clip is.
export function toneWav(seconds: number, sampleRate = 16000): Buffer {
  const samples = new Int16Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = Math.round(2000 * Math.sin((2 * Math.PI * 220 * i) / sampleRate));
  }
  return encodeWav({ sampleRate, channels: 1, samples });
}

// Makes a clip close to `targetBytes` out of a short spoken clip: the speech
// is repeated, and stored as stereo at a higher sample rate so the file is
// large without being long. The result stays under `maxSeconds`.
export function inflateWav(source: Pcm, targetBytes: number, maxSeconds: number): Buffer {
  const mono = new Int16Array(Math.floor(source.samples.length / source.channels));
  for (let i = 0; i < mono.length; i += 1) mono[i] = source.samples[i * source.channels];

  // Repeat each sample until the byte rate is high enough to reach the
  // target size inside the time limit.
  let repeat = 1;
  while (source.sampleRate * repeat * 4 * maxSeconds < targetBytes) repeat += 1;
  const sampleRate = source.sampleRate * repeat;
  const frames = Math.floor((targetBytes - 44) / 4);
  if (frames / sampleRate > maxSeconds) {
    throw new Error("cannot reach the target size inside the time limit");
  }
  const samples = new Int16Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    const value = mono[Math.floor(frame / repeat) % mono.length];
    samples[frame * 2] = value;
    samples[frame * 2 + 1] = value;
  }
  return encodeWav({ sampleRate, channels: 2, samples });
}
