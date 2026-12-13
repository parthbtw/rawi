"use client";

import { useCallback, useEffect, useState } from "react";
import { decodeEnvelope } from "./loudness";

export type RecordingState = "loading" | "ready" | "failed";

/** Story audio heard once is kept here, so it plays again offline. */
export const AUDIO_CACHE = "rawi-v2-audio";

type Loaded = {
  forUrl: string;
  src: string;
  envelope: Float32Array | null;
  failed: boolean;
};

type Audio = { data: ArrayBuffer; type: string };

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(AUDIO_CACHE);
  } catch {
    return null;
  }
}

/** The audio from this phone's cache, or else from the network (then kept). */
async function loadAudio(url: string, signal: AbortSignal): Promise<Audio> {
  const cache = await openCache();
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) return { data: await hit.arrayBuffer(), type: hit.headers.get("content-type") ?? "audio/wav" };
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`audio answered ${response.status}`);
  if (cache) void cache.put(url, response.clone()).catch(() => undefined);
  return { data: await response.arrayBuffer(), type: response.headers.get("content-type") ?? "audio/wav" };
}

/**
 * Loads a story's audio once, keeps it in memory for the player and on the
 * phone for offline use, and works out its loudness for the logo. If the
 * file cannot be fetched, the player tries the address itself, and the logo
 * stays still.
 */
export function useRecording(url: string | null): {
  src: string | null;
  state: RecordingState;
  envelope: Float32Array | null;
  fail: () => void;
} {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    loadAudio(url, controller.signal)
      .then(async ({ data, type }) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([data], { type }));
        setLoaded({ forUrl: url, src: objectUrl, envelope: null, failed: false });
        const envelope = await decodeEnvelope(data);
        if (controller.signal.aborted || !envelope) return;
        setLoaded((current) => (current && current.forUrl === url ? { ...current, envelope } : current));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoaded({ forUrl: url, src: url, envelope: null, failed: false });
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  const fail = useCallback(() => {
    setLoaded((current) => (current && current.forUrl === url ? { ...current, failed: true } : current));
  }, [url]);

  const current = loaded && loaded.forUrl === url ? loaded : null;
  return {
    src: current && !current.failed ? current.src : null,
    state: !url ? "failed" : current === null ? "loading" : current.failed ? "failed" : "ready",
    envelope: current?.envelope ?? null,
    fail,
  };
}
