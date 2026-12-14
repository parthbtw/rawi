// The live caption engine. See README.md in this folder.

export {
  LiveCaptioner,
  activityOf,
  createLiveCaptioner,
  type LiveActivity,
  type LiveLine,
  type LiveOptions,
  type LiveResult,
  type LiveSnapshot,
  type LiveState,
  type LoudnessFrame,
  type MissedPhrase,
  type PendingPhrase,
} from "@/lib/live/captioner";
export {
  handOverRecording,
  hasRecording,
  takeRecording,
  type HeardLine,
  type HeardRecording,
} from "@/lib/live/handoff";
export type { DelaySummary, PieceReport } from "@/lib/live/metrics";
export {
  microphonePermission,
  watchMicrophonePermission,
  type MicrophonePermission,
} from "@/lib/live/permission";
export {
  CaptionReveal,
  DEFAULT_REVEAL,
  captionWords,
  type RevealLine,
  type RevealTiming,
} from "@/lib/live/reveal";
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
export { QUIET_STOP_SECONDS, SESSION_LIMIT_SECONDS } from "@/lib/live/tuning";
export type { WakeLockState } from "@/lib/live/wakeLock";
export { useLiveCaptioner, useLiveSnapshot, useLoudness } from "@/lib/live/useLiveCaptioner";
