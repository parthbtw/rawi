// Where the live engine gets its audio: the microphone, or a recorded clip
// played into the same pipeline (the Majlis backup on demo day).

export type LiveErrorCode =
  // The person or the browser settings said no to the microphone.
  | "permission_denied"
  // The device has no microphone, or not the one asked for.
  | "no_microphone"
  // The microphone is held by something else, such as a phone call.
  | "microphone_busy"
  // The page is not on https (or localhost), so the browser hides the microphone.
  | "insecure_context"
  // The browser lacks the microphone or Web Audio APIs.
  | "unsupported"
  // Starting the audio failed for another reason.
  | "audio_failed"
  // The clip could not be decoded by this browser.
  | "clip_unreadable"
  // No speech service address is set (NEXT_PUBLIC_ASR_URL).
  | "no_service";

export class LiveError extends Error {
  readonly code: LiveErrorCode;

  constructor(code: LiveErrorCode, message?: string) {
    super(message ?? code);
    this.name = "LiveError";
    this.code = code;
  }
}

export type SourceEvent =
  // Mono audio at `sampleRate`. `at` is performance.now() when it arrived,
  // which is within a few milliseconds of when its last sample was heard.
  | { type: "chunk"; samples: Float32Array; sampleRate: number; at: number }
  // The system stopped the audio: screen locked, a call, another app.
  // `final` means it cannot come back without a new start from a tap.
  | { type: "interrupted"; final: boolean }
  // The audio runs again after an interruption.
  | { type: "resumed" }
  // A clip played to its end.
  | { type: "ended" };

export type SourceListener = (event: SourceEvent) => void;

export type AudioSource = {
  readonly kind: "microphone" | "clip";
  // The Web Audio node that captures: "worklet", or "script" on browsers
  // without AudioWorklet. Null before start() has finished.
  readonly captureKind: string | null;
  // Starts the audio. The Web Audio context was already made and resumed
  // when the source was created, inside the tap that asked for it, because
  // iPhone Safari keeps audio silent unless a tap started it.
  start(listener: SourceListener): Promise<void>;
  // Asks a paused context to run again. Inside a tap this can succeed where
  // it failed before.
  resume(): Promise<void>;
  // Releases the microphone and the audio context. Safe to call twice.
  stop(): void;
};

export type MicrophoneOptions = {
  // The browser's voice processing. When left out, the browser decides;
  // Chrome and Safari turn all three on.
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  deviceId?: string;
};

export type SourceRequest =
  | { kind: "microphone"; options?: MicrophoneOptions }
  // `playAloud` plays the clip on the speaker while it is captioned.
  | { kind: "clip"; audio: Blob | ArrayBuffer; playAloud?: boolean };
