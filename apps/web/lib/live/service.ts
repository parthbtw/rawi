// The two calls the live engine makes to the speech service, with answers
// the engine can act on. Shapes come from docs/contract.md through
// lib/asr; this file adds nothing to the contract.

import { TranscribeError, transcribeClip, type TranscribeFailure } from "@/lib/asr/client";
import type { HealthResponse, Segment } from "@/lib/asr/contract";

export type HealthOutcome =
  | { ok: true; health: HealthResponse }
  // unavailable: the service answered 503, the model could not be loaded.
  // network: no answer at all (offline, or the service could not be
  // reached). timeout: no answer in time, usually a model still waking.
  | { ok: false; reason: "unavailable" | "network" | "timeout" | "bad_response" };

export type TranscribeOutcome =
  | { ok: true; modelId: string; segments: Segment[] }
  | { ok: false; code: TranscribeFailure };

// The calls, so tests and other pages can pass their own.
export type SpeechTransport = {
  health(signal: AbortSignal): Promise<HealthOutcome>;
  transcribe(audio: Blob, name: string, signal: AbortSignal): Promise<TranscribeOutcome>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function httpTransport(
  baseUrl: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): SpeechTransport {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    async health(signal) {
      const timeout = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetchImpl(`${base}/health`, {
          signal: AbortSignal.any([signal, timeout]),
          cache: "no-store",
        });
      } catch (error) {
        if (signal.aborted) throw error;
        return { ok: false, reason: timeout.aborted ? "timeout" : "network" };
      }
      if (response.status === 503) return { ok: false, reason: "unavailable" };
      if (!response.ok) return { ok: false, reason: "bad_response" };
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        return { ok: false, reason: "bad_response" };
      }
      if (!isRecord(payload) || typeof payload.model_id !== "string") {
        return { ok: false, reason: "bad_response" };
      }
      return {
        ok: true,
        health: {
          status: typeof payload.status === "string" ? payload.status : "ok",
          model_id: payload.model_id,
          model_revision:
            typeof payload.model_revision === "string" ? payload.model_revision : null,
          streaming: typeof payload.streaming === "boolean" ? payload.streaming : undefined,
        },
      };
    },

    async transcribe(audio, name, signal) {
      const file = new File([audio], name, { type: "audio/wav" });
      try {
        const answer = await transcribeClip(base, file, { signal, timeoutMs, fetchImpl });
        return { ok: true, modelId: answer.model_id, segments: answer.segments };
      } catch (error) {
        if (signal.aborted) throw error;
        if (error instanceof TranscribeError) return { ok: false, code: error.code };
        return { ok: false, code: "network" };
      }
    },
  };
}
