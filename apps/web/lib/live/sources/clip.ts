// A recorded clip as a live audio source: the clip plays (aloud, or
// silently) and goes through the same cutting and captioning as the
// microphone, at the speed it plays. This is the Majlis host's backup for
// demo day: no microphone, no room noise, the same path to every phone.
//
// iPhone note, not yet checked on a device: Web Audio follows the ring and
// silent switch unless the page asks for "playback" audio, so the source
// sets navigator.audioSession.type to "playback" where Safari offers it and
// puts it back when the clip stops.

import {
  createCaptureNode,
  newAudioContext,
  withTimeout,
  type CaptureNode,
} from "@/lib/live/sources/capture";
import { LiveError, type AudioSource, type SourceListener } from "@/lib/live/sources/types";

type AudioSessionLike = { type: string };

function audioSession(): AudioSessionLike | null {
  if (typeof navigator === "undefined") return null;
  const session = (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession;
  return session && typeof session.type === "string" ? session : null;
}

// Call inside the tap that starts the clip.
export function createClipSource(
  audio: Blob | ArrayBuffer,
  options: { playAloud?: boolean } = {},
): AudioSource {
  const playAloud = options.playAloud ?? true;
  const session = playAloud ? audioSession() : null;
  const previousType = session?.type ?? null;
  if (session) session.type = "playback";
  let context: AudioContext;
  try {
    context = newAudioContext();
  } catch {
    if (session && previousType !== null) session.type = previousType;
    throw new LiveError("unsupported");
  }

  let player: AudioBufferSourceNode | null = null;
  let capture: CaptureNode | null = null;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (player) {
      player.onended = null;
      try {
        player.stop();
      } catch {
        // It had not started or already ended.
      }
      player.disconnect();
    }
    capture?.disconnect();
    void context.close().catch(() => {});
    if (session && previousType !== null) session.type = previousType;
  };

  return {
    kind: "clip",

    get captureKind() {
      return capture?.kind ?? null;
    },

    async start(listener: SourceListener) {
      let buffer: AudioBuffer;
      try {
        const data = audio instanceof Blob ? await audio.arrayBuffer() : audio.slice(0);
        buffer = await context.decodeAudioData(data);
      } catch {
        stop();
        throw new LiveError("clip_unreadable");
      }
      if (stopped) return;
      try {
        capture = await createCaptureNode(context, (samples) => {
          if (stopped) return;
          listener({
            type: "chunk",
            samples,
            sampleRate: context.sampleRate,
            at: performance.now(),
          });
        });
      } catch {
        stop();
        throw new LiveError("audio_failed");
      }
      if (stopped) return;
      player = context.createBufferSource();
      player.buffer = buffer;
      player.connect(capture.input);
      if (playAloud) player.connect(context.destination);
      player.onended = () => {
        if (stopped) return;
        // The last audio chunk may still be on its way from the audio
        // thread, so the end is reported a moment later.
        setTimeout(() => {
          if (!stopped) listener({ type: "ended" });
        }, 150);
      };
      const onState = () => {
        if (stopped) return;
        const state = context.state as string;
        if (state === "running") listener({ type: "resumed" });
        else if (state === "interrupted" || state === "suspended") {
          listener({ type: "interrupted", final: false });
        }
      };
      context.addEventListener("statechange", onState);
      if (context.state !== "running") await withTimeout(context.resume(), 1_000, undefined);
      player.start();
    },

    async resume() {
      if (!stopped) await context.resume().catch(() => {});
    },

    stop,
  };
}
