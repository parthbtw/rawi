// A stand-in for the speech service in the live engine tests. Every call
// waits until the test answers it, so the tests decide the order of events.

import type { Segment } from "@/lib/asr/contract";
import type { HealthOutcome, SpeechTransport, TranscribeOutcome } from "@/lib/live/service";

type Pending<T> = {
  resolve(value: T): void;
  reject(error: unknown): void;
  signal: AbortSignal;
};

export type TranscribeCall = Pending<TranscribeOutcome> & { audio: Blob; name: string };

function pending<T>(signal: AbortSignal): { call: Pending<T>; promise: Promise<T> } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  return { call: { resolve, reject, signal }, promise };
}

export class FakeService implements SpeechTransport {
  healthCalls: Pending<HealthOutcome>[] = [];
  transcribeCalls: TranscribeCall[] = [];

  health(signal: AbortSignal): Promise<HealthOutcome> {
    const { call, promise } = pending<HealthOutcome>(signal);
    this.healthCalls.push(call);
    return promise;
  }

  transcribe(audio: Blob, name: string, signal: AbortSignal): Promise<TranscribeOutcome> {
    const { call, promise } = pending<TranscribeOutcome>(signal);
    this.transcribeCalls.push({ ...call, audio, name });
    return promise;
  }

  // Answers the newest health call.
  healthy(modelId = "test-model"): void {
    this.lastHealth().resolve({
      ok: true,
      health: { status: "ok", model_id: modelId, model_revision: null, streaming: false },
    });
  }

  healthFails(reason: "unavailable" | "network" | "timeout" | "bad_response"): void {
    this.lastHealth().resolve({ ok: false, reason });
  }

  private lastHealth(): Pending<HealthOutcome> {
    const call = this.healthCalls.at(-1);
    if (!call) throw new Error("No health call to answer.");
    return call;
  }
}

export function answer(call: TranscribeCall, segments: Segment[] | string, modelId = "test-model") {
  const list =
    typeof segments === "string" ? [{ id: 0, start: 0, end: 1, text: segments }] : segments;
  call.resolve({ ok: true, modelId, segments: list });
}
