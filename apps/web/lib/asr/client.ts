import {
  ASR_ERROR_CODES,
  type AsrErrorCode,
  type HealthResponse,
  type Segment,
  type TranscribeResponse,
} from "@/lib/asr/contract";

// Modal answers an HTTP request with a redirect after 150 seconds, which a
// browser call cannot follow. Stop a little earlier and say so plainly.
export const TRANSCRIBE_TIMEOUT_MS = 145_000;

export type TranscribeFailure =
  | AsrErrorCode
  | "network"
  | "timeout"
  | "bad_response";

export class TranscribeError extends Error {
  readonly code: TranscribeFailure;

  constructor(code: TranscribeFailure, message: string) {
    super(message);
    this.name = "TranscribeError";
    this.code = code;
  }
}

const FRIENDLY: Record<TranscribeFailure, string> = {
  invalid_request: "The speech service could not read this upload.",
  audio_too_large: "This file is larger than 25 MB. Choose a shorter clip.",
  unsupported_audio:
    "The speech service could not read this audio. Try a WAV, MP3 or M4A file.",
  audio_too_long:
    "This clip is longer than 5 minutes. Choose a clip of 5 minutes or less.",
  internal_error: "The speech service had a problem. Try again.",
  // The service answers this only when the model failed to load for good.
  model_unavailable: "The speech model is not available right now. Try again later.",
  network:
    "The speech service could not be reached. It may still be waking up. Wait a minute, check your connection and try again.",
  timeout:
    "The speech service took too long. It may still be waking up. Wait a minute and try again, or use a shorter clip.",
  bad_response: "The speech service sent an answer this page does not understand.",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSegment(value: unknown): Segment | null {
  if (!isRecord(value)) return null;
  const { id, start, end, text } = value;
  if (
    typeof id !== "number" ||
    typeof start !== "number" ||
    typeof end !== "number" ||
    typeof text !== "string"
  ) {
    return null;
  }
  return { id, start, end, text };
}

// Reads a 200 answer from POST /transcribe. Unknown extra fields are ignored
// so the service can grow without breaking this page.
export function parseTranscribeResponse(value: unknown): TranscribeResponse | null {
  if (!isRecord(value)) return null;
  const { model_id, language, duration, segments } = value;
  if (
    typeof model_id !== "string" ||
    typeof duration !== "number" ||
    !Array.isArray(segments)
  ) {
    return null;
  }
  const parsed: Segment[] = [];
  for (const item of segments) {
    const segment = parseSegment(item);
    if (segment === null) return null;
    parsed.push(segment);
  }
  return {
    model_id,
    language: typeof language === "string" ? language : "ar",
    duration,
    segments: parsed,
  };
}

function errorCode(value: unknown): AsrErrorCode | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  const code = value.error.code;
  return (ASR_ERROR_CODES as readonly unknown[]).includes(code)
    ? (code as AsrErrorCode)
    : null;
}

type TranscribeOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

// Sends one clip straight from the browser to POST /transcribe.
export async function transcribeClip(
  baseUrl: string,
  file: File,
  options: TranscribeOptions = {},
): Promise<TranscribeResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  const body = new FormData();
  body.append("audio", file, file.name);

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/transcribe`, {
      method: "POST",
      body,
      signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new TranscribeError("timeout", FRIENDLY.timeout);
    throw new TranscribeError("network", FRIENDLY.network);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code = errorCode(payload) ?? "bad_response";
    throw new TranscribeError(code, FRIENDLY[code]);
  }
  const parsed = parseTranscribeResponse(payload);
  if (parsed === null) {
    throw new TranscribeError("bad_response", FRIENDLY.bad_response);
  }
  return parsed;
}

// Asks GET /health once. On a cold service the answer comes only after the
// model has loaded, so this both warms the service and reports its model.
// Returns null when the service does not answer in time or is unavailable.
export async function fetchHealth(
  baseUrl: string,
  options: TranscribeOptions = {},
): Promise<HealthResponse | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/health`, { signal });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.model_id !== "string") return null;
    return {
      status: typeof payload.status === "string" ? payload.status : "ok",
      model_id: payload.model_id,
      model_revision:
        typeof payload.model_revision === "string" ? payload.model_revision : null,
      streaming: typeof payload.streaming === "boolean" ? payload.streaming : undefined,
    };
  } catch {
    return null;
  }
}
