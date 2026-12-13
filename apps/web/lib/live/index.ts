// The live caption engine. See README.md in this folder.

export {
  LiveCaptioner,
  createLiveCaptioner,
  type LiveLine,
  type LiveOptions,
  type LiveResult,
  type LiveSnapshot,
  type LiveState,
  type MissedPhrase,
  type PendingPhrase,
} from "@/lib/live/captioner";
export type { DelaySummary, PieceReport } from "@/lib/live/metrics";
export type { ServiceStatus } from "@/lib/live/sender";
export type { HealthOutcome, SpeechTransport, TranscribeOutcome } from "@/lib/live/service";
export { httpTransport } from "@/lib/live/service";
export {
  PLACEHOLDER_LINES,
  SAVED_CAPTIONS_MODEL_ID,
  savedCaptionsTransport,
} from "@/lib/live/savedCaptions";
export {
  LiveError,
  type AudioSource,
  type LiveErrorCode,
  type MicrophoneOptions,
  type SourceRequest,
} from "@/lib/live/sources/types";
export type { WakeLockState } from "@/lib/live/wakeLock";
export { useLiveCaptioner, useLiveSnapshot } from "@/lib/live/useLiveCaptioner";
