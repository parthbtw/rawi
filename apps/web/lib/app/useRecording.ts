"use client";

import { useCallback, useEffect, useState } from "react";
import { decodeEnvelope } from "./loudness";

export type RecordingState = "loading" | "ready" | "failed";

type Loaded = {
  forUrl: string;
  src: string;
  envelope: Float32Array | null;
  failed: boolean;
};

/**
 * Loads a story's audio once, keeps it in memory for the player, and works
 * out its loudness for the logo. If the file cannot be fetched, the player
 * tries the address itself, and the logo stays still.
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
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`audio answered ${response.status}`);
        const data = await response.arrayBuffer();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(
          new Blob([data], { type: response.headers.get("content-type") ?? "audio/wav" }),
        );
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
