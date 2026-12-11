import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contractAudioType, prepareAudioFile } from "@/lib/asr/audioFile";
import {
  TranscribeError,
  fetchHealth,
  parseTranscribeResponse,
  transcribeClip,
} from "@/lib/asr/client";
import {
  ACCEPTED_AUDIO_TYPES,
  ASR_ERROR_CODES,
  MAX_CLIP_SECONDS,
  MAX_FILE_BYTES,
} from "@/lib/asr/contract";

const contract = readFileSync(
  join(__dirname, "..", "..", "..", "docs", "contract.md"),
  "utf8",
);

describe("speech service contract values", () => {
  it("accepts exactly the audio types docs/contract.md lists", () => {
    const row = contract.split("\n").find((line) => line.startsWith("| `audio` |"));
    const listed = [...(row ?? "").matchAll(/`(audio\/[a-z0-9-]+)`/g)].map(
      (match) => match[1],
    );
    expect([...ACCEPTED_AUDIO_TYPES].sort()).toEqual(listed.sort());
  });

  it("uses the size and length limits docs/contract.md states", () => {
    expect(contract).toContain("at most 25 MB and at most 300 seconds");
    expect(MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    expect(MAX_CLIP_SECONDS).toBe(300);
  });

  it("knows every HTTP error code in docs/contract.md", () => {
    const section = contract.slice(contract.indexOf("### 1.4 Errors"));
    const table = section.slice(0, section.indexOf("On the WebSocket"));
    const listed = [...table.matchAll(/^\| `([a-z_]+)` \|/gm)].map((match) => match[1]);
    expect([...ASR_ERROR_CODES].sort()).toEqual(listed.sort());
  });
});

describe("audio file checks", () => {
  it.each([
    ["memo.m4a", "audio/x-m4a", "audio/mp4"],
    ["memo.m4a", "audio/m4a", "audio/mp4"],
    ["song.mp3", "audio/mp3", "audio/mpeg"],
    ["clip.wav", "audio/wave", "audio/wav"],
    ["clip.wav", "audio/x-wav", "audio/x-wav"],
    ["clip.flac", "audio/x-flac", "audio/flac"],
    ["clip.webm", "audio/webm;codecs=opus", "audio/webm"],
    ["memo.M4A", "", "audio/mp4"],
    ["clip.ogg", "application/octet-stream", "audio/ogg"],
  ])("labels %s (%s) as %s", (name, type, expected) => {
    expect(contractAudioType(name, type)).toBe(expected);
  });

  it.each([
    ["video.mov", "video/quicktime"],
    ["notes.txt", "text/plain"],
    ["noextension", ""],
    ["clip.wav", "video/mp4"],
  ])("refuses %s (%s)", (name, type) => {
    expect(contractAudioType(name, type)).toBeNull();
  });

  it("relabels an iPhone voice memo without changing its bytes", async () => {
    const memo = new File([new Uint8Array([1, 2, 3, 4])], "New Recording.m4a", {
      type: "audio/x-m4a",
    });
    const prepared = prepareAudioFile(memo);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.file.type).toBe("audio/mp4");
    expect(prepared.file.name).toBe("New Recording.m4a");
    expect(new Uint8Array(await prepared.file.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );
  });

  it("refuses an empty file, a file over 25 MB and a video", () => {
    const empty = prepareAudioFile(new File([], "a.wav", { type: "audio/wav" }));
    expect(empty).toMatchObject({ ok: false, problem: "empty" });

    const big = new File([new Uint8Array(1)], "a.wav", { type: "audio/wav" });
    Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
    expect(prepareAudioFile(big)).toMatchObject({ ok: false, problem: "too_large" });

    const atLimit = new File([new Uint8Array(1)], "a.wav", { type: "audio/wav" });
    Object.defineProperty(atLimit, "size", { value: MAX_FILE_BYTES });
    expect(prepareAudioFile(atLimit).ok).toBe(true);

    const video = new File([new Uint8Array(1)], "a.mov", { type: "video/quicktime" });
    expect(prepareAudioFile(video)).toMatchObject({ ok: false, problem: "unsupported" });
  });
});

describe("transcribeClip", () => {
  const clip = new File([new Uint8Array([0, 1])], "clip.wav", { type: "audio/wav" });
  const answer = {
    model_id: "stub",
    language: "ar",
    duration: 6.4,
    segments: [
      { id: 0, start: 0, end: 2.8, text: "a" },
      { id: 1, start: 3.1, end: 6.2, text: "b" },
    ],
  };

  it("posts the clip as the audio field and returns the transcript", async () => {
    let seenUrl = "";
    let seenBody: FormData | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenBody = init.body as FormData;
      expect(init.method).toBe("POST");
      return Response.json({ ...answer, revision: "abc" });
    }) as unknown as typeof fetch;

    const result = await transcribeClip("https://asr.example/", clip, { fetchImpl });
    expect(seenUrl).toBe("https://asr.example/transcribe");
    const sent = (seenBody as unknown as FormData).get("audio") as File;
    expect(sent.name).toBe("clip.wav");
    expect(sent.type).toBe("audio/wav");
    expect(result).toEqual(answer);
  });

  it.each([
    [413, "audio_too_large"],
    [415, "unsupported_audio"],
    [422, "audio_too_long"],
    [503, "model_unavailable"],
  ])("turns HTTP %i into the %s error", async (status, code) => {
    const fetchImpl = (async () =>
      Response.json({ error: { code, message: "x" } }, { status })) as unknown as typeof fetch;
    const error = await transcribeClip("https://asr.example", clip, { fetchImpl }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(TranscribeError);
    expect((error as TranscribeError).code).toBe(code);
    expect((error as TranscribeError).message.length).toBeGreaterThan(10);
  });

  it("reports a network failure and an answer it cannot read", async () => {
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(
      transcribeClip("https://asr.example", clip, { fetchImpl: offline }),
    ).rejects.toMatchObject({ code: "network" });

    const html = (async () =>
      new Response("<html>", { status: 502 })) as unknown as typeof fetch;
    await expect(
      transcribeClip("https://asr.example", clip, { fetchImpl: html }),
    ).rejects.toMatchObject({ code: "bad_response" });

    const wrongShape = (async () =>
      Response.json({ model_id: "stub", duration: 1, segments: [{ id: 0 }] })) as unknown as typeof fetch;
    await expect(
      transcribeClip("https://asr.example", clip, { fetchImpl: wrongShape }),
    ).rejects.toMatchObject({ code: "bad_response" });
  });

  it("gives up with a timeout error when the service is too slow", async () => {
    const slow = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as unknown as typeof fetch;
    await expect(
      transcribeClip("https://asr.example", clip, { fetchImpl: slow, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("rejects an answer with no segments array", () => {
    expect(parseTranscribeResponse({ model_id: "stub", duration: 1 })).toBeNull();
    expect(parseTranscribeResponse(null)).toBeNull();
  });
});

describe("fetchHealth", () => {
  const respond = (body: unknown, status = 200) =>
    (async (url: string) => {
      expect(url).toBe("https://asr.example/health");
      return Response.json(body, { status });
    }) as unknown as typeof fetch;

  it("reads the answer of contract version 1", async () => {
    const health = await fetchHealth("https://asr.example/", {
      fetchImpl: respond({ status: "ok", model_id: "stub" }),
    });
    expect(health).toEqual({
      status: "ok",
      model_id: "stub",
      model_revision: null,
      streaming: undefined,
    });
  });

  it("reads the model revision and streaming flag of contract version 2", async () => {
    const health = await fetchHealth("https://asr.example", {
      fetchImpl: respond({
        status: "ok",
        model_id: "org/model",
        model_revision: "0123456789abcdef0123456789abcdef01234567",
        streaming: false,
      }),
    });
    expect(health?.model_id).toBe("org/model");
    expect(health?.model_revision).toBe("0123456789abcdef0123456789abcdef01234567");
    expect(health?.streaming).toBe(false);
  });

  it("returns null when the model failed to load, the answer is odd or nothing answers", async () => {
    const unavailable = respond({ error: { code: "model_unavailable", message: "x" } }, 503);
    expect(await fetchHealth("https://asr.example", { fetchImpl: unavailable })).toBeNull();
    expect(
      await fetchHealth("https://asr.example", { fetchImpl: respond({ status: "ok" }) }),
    ).toBeNull();
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await fetchHealth("https://asr.example", { fetchImpl: offline })).toBeNull();
  });
});
