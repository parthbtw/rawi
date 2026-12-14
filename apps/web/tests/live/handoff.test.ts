import { afterEach, describe, expect, it } from "vitest";
import { handOverRecording, hasRecording, type HeardRecording, takeRecording } from "@/lib/live/handoff";

function recording(seconds = 3): HeardRecording {
  return {
    lines: [{ id: 0, start: 0.2, end: 2.4, text: "كان أبوي يربي الهجن" }],
    audio: new Blob([new Uint8Array(44 + seconds * 32_000)], { type: "audio/wav" }),
    seconds,
    modelId: "test-model",
    from: "listen",
  };
}

afterEach(() => {
  takeRecording();
});

describe("handoff", () => {
  it("passes one recording on, once", () => {
    expect(hasRecording()).toBe(false);
    expect(takeRecording()).toBeNull();
    const heard = recording();
    handOverRecording(heard);
    expect(hasRecording()).toBe(true);
    expect(takeRecording()).toBe(heard);
    expect(hasRecording()).toBe(false);
    expect(takeRecording()).toBeNull();
  });

  it("keeps only the newest recording", () => {
    handOverRecording(recording(2));
    const newer = recording(5);
    handOverRecording(newer);
    expect(takeRecording()).toBe(newer);
    expect(takeRecording()).toBeNull();
  });
});
