// The loudness of a recording over time, so the logo can follow a saved
// story's voice while it plays, the way it follows a live voice. Worked out
// once in the browser from the audio file itself; nothing is sent anywhere.

/** One loudness value for every 20 ms of audio, like the live meter. */
export const FRAME_SECONDS = 0.02;

/** The RMS loudness (0 to 1) of each frame of mono samples. */
export function envelopeFrom(
  samples: Float32Array,
  sampleRate: number,
  frameSeconds: number = FRAME_SECONDS,
): Float32Array {
  const size = Math.max(1, Math.round(sampleRate * frameSeconds));
  const frames = Math.ceil(samples.length / size);
  const envelope = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    const start = frame * size;
    const end = Math.min(samples.length, start + size);
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += samples[i] * samples[i];
    envelope[frame] = Math.sqrt(sum / Math.max(1, end - start));
  }
  return envelope;
}

/** The loudness at a moment of the recording; 0 outside it. */
export function loudnessAt(
  envelope: Float32Array,
  seconds: number,
  frameSeconds: number = FRAME_SECONDS,
): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  const index = Math.floor(seconds / frameSeconds);
  return index < envelope.length ? envelope[index] : 0;
}

type OfflineContextClass = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

/**
 * Decodes an audio file and returns its loudness envelope, or null when the
 * browser cannot decode it. The logo then simply stays open.
 */
export async function decodeEnvelope(data: ArrayBuffer): Promise<Float32Array | null> {
  if (typeof window === "undefined") return null;
  const Context: OfflineContextClass | undefined =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: OfflineContextClass }).webkitOfflineAudioContext;
  if (!Context) return null;
  try {
    // The context is only used to decode, so its own length does not matter.
    const context = new Context(1, 1, 16000);
    const buffer = await context.decodeAudioData(data.slice(0));
    return envelopeFrom(buffer.getChannelData(0), buffer.sampleRate);
  } catch {
    return null;
  }
}
