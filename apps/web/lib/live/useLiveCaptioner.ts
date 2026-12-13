"use client";

// React bindings for the live caption engine.

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createLiveCaptioner,
  type LiveCaptioner,
  type LiveOptions,
  type LiveSnapshot,
} from "@/lib/live/captioner";

const noSubscription = () => () => {};

// One engine for the life of the component, disposed on unmount. The
// options are read once, when the engine is made.
export function useLiveCaptioner(options: LiveOptions): LiveCaptioner {
  const [captioner] = useState(() => createLiveCaptioner(options));
  useEffect(() => () => captioner.dispose(), [captioner]);
  return captioner;
}

// The engine's state, re-rendered when it changes. Not called for the voice
// level, which changes every 20 ms: read captioner.getLevel() in
// requestAnimationFrame instead.
export function useLiveSnapshot(captioner: LiveCaptioner | null): LiveSnapshot | null {
  return useSyncExternalStore(
    captioner ? captioner.subscribe : noSubscription,
    () => (captioner ? captioner.getSnapshot() : null),
    () => null,
  );
}
