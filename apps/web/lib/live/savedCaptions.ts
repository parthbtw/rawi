// A stand-in for the speech service that answers every piece with saved
// placeholder lines, for builds that cannot reach the service: preview
// builds (they are not on its list of allowed addresses), local work
// without the stub, and demos of a screen. The microphone, the cutting and
// the timing all run for real; only the words are placeholders.
//
// The lines are the stub speech service's placeholder sentences
// (services/asr/rawi_asr/stub.py), so every build without the real model
// shows the same text. They are not a transcript of what was said.

import type { SpeechTransport } from "@/lib/live/service";
import { SAMPLE_RATE } from "@/lib/live/tuning";
import { WAV_HEADER_BYTES } from "@/lib/live/wav";

export const SAVED_CAPTIONS_MODEL_ID = "saved-captions";

export const PLACEHOLDER_LINES: readonly string[] = [
  "السلام عليكم ورحمة الله وبركاته",
  "أنا من أهل الظفرة وبخبركم عن حياتنا قبل",
  "كنا نسكن في ليوا بين النخيل والرمال",
  "في الصيف نجني الرطب ونسويه تمر",
  "أبوي كان يربي الهجن ويشارك في المزاينة",
  "والصقارة هواية ورثناها من أجدادنا",
  "أمي كانت تغزل السدو وتسف الخوص",
  "وأهل البحر كانوا يغوصون على اللؤلؤ",
  "الضيف نستقبله بالقهوة والتمر",
  "والشاعر يقول القصيد في المجلس",
  "هذا تراثنا ولازم نحافظ عليه",
  "وشكرا لكم على حسن الاستماع",
];

// One placeholder line for about this much audio.
const SECONDS_PER_LINE = 3.5;

export type SavedCaptionsOptions = {
  lines?: readonly string[];
  // How long each answer takes, like a request to the real service.
  answerMs?: number;
};

function wait<T>(ms: number, signal: AbortSignal, value: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => resolve(value), ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export function savedCaptionsTransport(options: SavedCaptionsOptions = {}): SpeechTransport {
  const lines = options.lines && options.lines.length > 0 ? options.lines : PLACEHOLDER_LINES;
  const answerMs = options.answerMs ?? 900;
  let next = 0;
  return {
    health(signal) {
      return wait(Math.round(answerMs / 3), signal, {
        ok: true as const,
        health: {
          status: "ok",
          model_id: SAVED_CAPTIONS_MODEL_ID,
          model_revision: null,
          streaming: false,
        },
      });
    },
    transcribe(audio, _name, signal) {
      // A piece is a 16 bit mono WAV, so its length follows from its size.
      const seconds = Math.max(0, (audio.size - WAV_HEADER_BYTES) / (2 * SAMPLE_RATE));
      const count = Math.max(1, Math.round(seconds / SECONDS_PER_LINE));
      const segments = Array.from({ length: count }, (_, id) => ({
        id,
        start: (seconds * id) / count,
        end: (seconds * (id + 1)) / count,
        text: lines[next++ % lines.length],
      }));
      return wait(answerMs, signal, {
        ok: true as const,
        modelId: SAVED_CAPTIONS_MODEL_ID,
        segments,
      });
    },
  };
}
