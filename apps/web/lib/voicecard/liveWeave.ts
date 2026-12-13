import { CARD_SAMPLE_RATE } from "@/lib/voicecard/limits";
import { PatternBuilder, type WovenPattern } from "@/lib/voicecard/pattern";
import { parseWav } from "@/lib/voicecard/wav";

// Weaves the card's pattern while the person speaks. The live captions
// engine keeps the recording so far as a WAV (`getRecording()`); each
// update reads it and adds only the new samples to a PatternBuilder, so a
// minute of audio costs little. Once recording stops, the pattern equals
// the one the server weaves from the uploaded file.

export class LiveWeaver {
  private builder = new PatternBuilder(CARD_SAMPLE_RATE);
  private used = 0;
  private busy = false;

  constructor(private readonly getRecording: () => Blob | null) {}

  // The pattern of everything heard so far, or null when there is no
  // recording yet or an update is already running.
  async update(): Promise<WovenPattern | null> {
    if (this.busy) return null;
    const blob = this.getRecording();
    if (blob === null) return null;
    this.busy = true;
    try {
      const audio = parseWav(new Uint8Array(await blob.arrayBuffer()));
      if (audio.sampleRate !== CARD_SAMPLE_RATE || audio.channels !== 1) return null;
      // A shorter recording means a new session started.
      if (audio.samples.length < this.used) this.reset();
      if (audio.samples.length > this.used) {
        this.builder.append(audio.samples.subarray(this.used));
        this.used = audio.samples.length;
      }
      return this.builder.pattern();
    } catch {
      return null;
    } finally {
      this.busy = false;
    }
  }

  reset(): void {
    this.builder = new PatternBuilder(CARD_SAMPLE_RATE);
    this.used = 0;
  }
}
