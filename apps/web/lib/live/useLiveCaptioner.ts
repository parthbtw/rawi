"use client";

// React bindings for the live caption engine.

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import {
  createLiveCaptioner,
  type LiveCaptioner,
  type LiveOptions,
  type LiveSnapshot,
  type LoudnessFrame,
} from "@/lib/live/captioner";

// One engine for the life of the component, released on unmount. The
// options are read once, when the engine is made.
export function useLiveCaptioner(options: LiveOptions): LiveCaptioner {
  const [captioner] = useState(() => createLiveCaptioner(options));
  useEffect(() => () => captioner.dispose(), [captioner]);
  return captioner;
}

// The engine's state, re-rendered when it changes. It does not carry the
// loudness, which changes every 20 ms: use useLoudness for that.
export function useLiveSnapshot(captioner: LiveCaptioner): LiveSnapshot {
  return useSyncExternalStore(captioner.subscribe, captioner.getSnapshot, captioner.getSnapshot);
}

// Calls `onFrame` with every loudness frame, without re-rendering. Write
// to the page from it directly, for example the logo's setLoudness or a
// CSS variable for the gradient's glow.
export function useLoudness(
  captioner: LiveCaptioner,
  onFrame: (frame: LoudnessFrame) => void,
): void {
  const handle = useEffectEvent(onFrame);
  useEffect(() => captioner.onLoudness((frame) => handle(frame)), [captioner]);
}
