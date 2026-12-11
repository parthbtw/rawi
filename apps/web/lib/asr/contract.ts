// The speech service half of docs/contract.md as the web app sees it. Change
// the contract first, then this file.

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_CLIP_SECONDS = 300;

export const ACCEPTED_AUDIO_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/flac",
] as const;

export type AcceptedAudioType = (typeof ACCEPTED_AUDIO_TYPES)[number];

export type Segment = {
  id: number;
  start: number;
  end: number;
  text: string;
};

export type TranscribeResponse = {
  model_id: string;
  language: string;
  duration: number;
  segments: Segment[];
};

// GET /health. The last two fields arrived with contract version 2, so they
// are optional here and the page works against either version.
export type HealthResponse = {
  status: string;
  model_id: string;
  // The commit id of the model that was loaded. Null for the stub.
  model_revision?: string | null;
  // False when the model has no live captions.
  streaming?: boolean;
};

export const ASR_ERROR_CODES = [
  "invalid_request",
  "audio_too_large",
  "unsupported_audio",
  "audio_too_long",
  "internal_error",
  "model_unavailable",
] as const;

export type AsrErrorCode = (typeof ASR_ERROR_CODES)[number];
