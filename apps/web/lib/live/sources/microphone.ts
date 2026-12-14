// The microphone as a live audio source.
//
// iPhone Safari, which comes first for Rawi:
// - getUserMedia needs https (or localhost) and asks the person once.
// - Audio only runs from a context that a tap started, so the context is
//   made when the source is created, inside the tap.
// - When the screen locks, a call comes in or the person switches apps,
//   capture stops: the track is muted or ends, and the context reports the
//   non standard state "interrupted". The engine notices that audio stopped
//   and asks for a tap to go on if it does not come back by itself.

import {
  createCaptureNode,
  newAudioContext,
  withTimeout,
  type CaptureNode,
} from "@/lib/live/sources/capture";
import {
  LiveError,
  type AudioSource,
  type LiveErrorCode,
  type MicrophoneOptions,
  type SourceListener,
} from "@/lib/live/sources/types";

// Maps a getUserMedia failure to what the page can tell the person.
export function microphoneErrorCode(error: unknown): LiveErrorCode {
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "permission_denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "no_microphone";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "microphone_busy";
    default:
      return "audio_failed";
  }
}

function constraints(options: MicrophoneOptions): MediaTrackConstraints {
  const audio: MediaTrackConstraints = { channelCount: { ideal: 1 } };
  if (options.echoCancellation !== undefined) audio.echoCancellation = options.echoCancellation;
  if (options.noiseSuppression !== undefined) audio.noiseSuppression = options.noiseSuppression;
  if (options.autoGainControl !== undefined) audio.autoGainControl = options.autoGainControl;
  if (options.deviceId) audio.deviceId = { exact: options.deviceId };
  return audio;
}

// Call inside the tap that starts listening.
export function createMicrophoneSource(options: MicrophoneOptions = {}): AudioSource {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    throw new LiveError("insecure_context");
  }
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new LiveError("unsupported");
  }
  let context: AudioContext;
  try {
    context = newAudioContext();
  } catch {
    throw new LiveError("unsupported");
  }

  let stream: MediaStream | null = null;
  let capture: CaptureNode | null = null;
  let input: MediaStreamAudioSourceNode | null = null;
  let stopped = false;
  let detach: (() => void) | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    detach?.();
    capture?.disconnect();
    input?.disconnect();
    for (const track of stream?.getTracks() ?? []) track.stop();
    void context.close().catch(() => {});
  };

  return {
    kind: "microphone",

    get captureKind() {
      return capture?.kind ?? null;
    },

    async start(listener: SourceListener) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: constraints(options),
          video: false,
        });
      } catch (error) {
        stop();
        throw new LiveError(microphoneErrorCode(error));
      }
      if (stopped) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      const track = stream.getAudioTracks()[0];
      if (!track) {
        stop();
        throw new LiveError("no_microphone");
      }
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
        input = context.createMediaStreamSource(stream);
        input.connect(capture.input);
      } catch {
        stop();
        throw new LiveError("audio_failed");
      }

      const onEnded = () => {
        if (!stopped) listener({ type: "interrupted", final: true });
      };
      const onMute = () => {
        if (!stopped) listener({ type: "interrupted", final: false });
      };
      const onUnmute = () => {
        if (!stopped) listener({ type: "resumed" });
      };
      const onState = () => {
        if (stopped) return;
        // "interrupted" is Safari's own state, outside the standard list.
        const state = context.state as string;
        if (state === "running") listener({ type: "resumed" });
        else if (state === "interrupted" || state === "suspended") {
          listener({ type: "interrupted", final: false });
        }
      };
      track.addEventListener("ended", onEnded);
      track.addEventListener("mute", onMute);
      track.addEventListener("unmute", onUnmute);
      context.addEventListener("statechange", onState);
      detach = () => {
        track.removeEventListener("ended", onEnded);
        track.removeEventListener("mute", onMute);
        track.removeEventListener("unmute", onUnmute);
        context.removeEventListener("statechange", onState);
      };

      // A context that a tap made should already run. If it does not within
      // a second, the engine's stall check reports it.
      if (context.state !== "running") {
        await withTimeout(context.resume(), 1_000, undefined);
      }
    },

    async resume() {
      if (stopped) return;
      await withTimeout(context.resume(), 1_000, undefined);
    },

    stop,
  };
}
