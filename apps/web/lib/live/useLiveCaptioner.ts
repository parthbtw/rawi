"use client";

// React bindings for the live caption engine.

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createLiveCaptioner,
  type LiveCaptioner,
  type LiveOptions,
  type LiveSnapshot,
} from "@/lib/live/captioner";

// One engine for the life of the component, released on unmount. The
// options are read once, when the engine is made.
export function useLiveCaptioner(options: LiveOptions): LiveCaptioner {
  const [captioner] = useState(() => createLiveCaptioner(options));
  useEffect(() => () => captioner.dispose(), [captioner]);
  return captioner;
}

// The engine's state, re-rendered when it changes. It does not carry the
// voice level, which changes every 20 ms: read captioner.getLevel() in
// requestAnimationFrame instead.
export function useLiveSnapshot(captioner: LiveCaptioner): LiveSnapshot {
  return useSyncExternalStore(captioner.subscribe, captioner.getSnapshot, captioner.getSnapshot);
}
