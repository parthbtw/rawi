import { describe, expect, it } from "vitest";
import { createLiveCaptioner } from "@/lib/live/captioner";
import {
  PLACEHOLDER_LINES,
  SAVED_CAPTIONS_MODEL_ID,
  savedCaptionsTransport,
} from "@/lib/live/savedCaptions";
import { wavBlob } from "@/lib/live/wav";

describe("savedCaptionsTransport", () => {
  it("answers /health with its own model name", async () => {
    const transport = savedCaptionsTransport({ answerMs: 3 });
    const outcome = await transport.health(new AbortController().signal);
    expect(outcome).toMatchObject({ ok: true, health: { model_id: SAVED_CAPTIONS_MODEL_ID } });
  });

  it("gives about one placeholder line per 3.5 s of audio, in order across pieces", async () => {
    const transport = savedCaptionsTransport({ answerMs: 1 });
    const signal = new AbortController().signal;
    const first = await transport.transcribe(wavBlob(new Float32Array(16_000 * 7), 16_000), "a.wav", signal);
    const second = await transport.transcribe(wavBlob(new Float32Array(16_000 * 2), 16_000), "b.wav", signal);
    expect(first.ok && first.segments.map((segment) => segment.text)).toEqual([
      PLACEHOLDER_LINES[0],
      PLACEHOLDER_LINES[1],
    ]);
    expect(first.ok && first.segments[1]).toMatchObject({ start: 3.5, end: 7 });
    expect(second.ok && second.segments.map((segment) => segment.text)).toEqual([
      PLACEHOLDER_LINES[2],
    ]);
  });

  it("stops when the engine gives up a piece", async () => {
    const transport = savedCaptionsTransport({ answerMs: 10_000 });
    const controller = new AbortController();
    const answer = transport.transcribe(wavBlob(new Float32Array(160), 16_000), "c.wav", controller.signal);
    controller.abort();
    await expect(answer).rejects.toBeDefined();
  });

  it("lets the engine start without a speech service address", async () => {
    const captioner = createLiveCaptioner({
      asrUrl: null,
      transport: savedCaptionsTransport({ answerMs: 1 }),
      wakeLock: false,
      createSource: () => ({
        kind: "microphone",
        captureKind: "worklet",
        start: async () => {},
        resume: async () => {},
        stop: () => {},
      }),
    });
    await captioner.start();
    expect(captioner.getSnapshot().state).toBe("listening");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(captioner.getSnapshot()).toMatchObject({
      service: "ready",
      modelId: SAVED_CAPTIONS_MODEL_ID,
    });
    captioner.dispose();
  });
});
