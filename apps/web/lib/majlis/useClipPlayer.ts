"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipCue, type ClipSegment } from "@/lib/majlis/clips";

// Plays a prepared clip aloud and hands out each line as the audio reaches
// its end. The check runs on a timer and on the audio's own time updates,
// not on animation frames, so it goes on while the host page is behind the
// big screen's window. Only the voice meter uses animation frames.

export type ClipPhase = "idle" | "playing" | "ended" | "error";

export type ClipPlayerState = { phase: ClipPhase; sent: number; total: number };

const CHECK_MS = 100;

type Session = {
  audio: HTMLAudioElement;
  context: AudioContext | null;
  timer: ReturnType<typeof setInterval>;
  frame: number;
};

function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
  return Math.sqrt(sum / samples.length);
}

export function useClipPlayer(options: {
  onLine: (line: ClipSegment) => void;
  onLevel?: (rms: number) => void;
}): {
  state: ClipPlayerState;
  // Call from the tap itself: browsers play audio only after a tap.
  play: (clip: { url: string; segments: readonly ClipSegment[] }) => void;
  stop: () => void;
} {
  const handlers = useRef(options);
  useEffect(() => {
    handlers.current = options;
  });
  const [state, setState] = useState<ClipPlayerState>({ phase: "idle", sent: 0, total: 0 });
  const session = useRef<Session | null>(null);

  const end = useCallback((phase: ClipPhase) => {
    const current = session.current;
    session.current = null;
    if (current !== null) {
      clearInterval(current.timer);
      cancelAnimationFrame(current.frame);
      current.audio.pause();
      void current.context?.close().catch(() => {});
    }
    handlers.current.onLevel?.(0);
    setState((before) => ({ ...before, phase }));
  }, []);

  const stop = useCallback(() => end("idle"), [end]);

  const play = useCallback(
    (clip: { url: string; segments: readonly ClipSegment[] }) => {
      if (session.current !== null) end("idle");
      const audio = new Audio(clip.url);
      audio.preload = "auto";
      const cue = new ClipCue(clip.segments);
      let context: AudioContext | null = null;
      let analyser: AnalyserNode | null = null;
      try {
        context = new AudioContext();
        const source = context.createMediaElementSource(audio);
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        analyser.connect(context.destination);
        void context.resume().catch(() => {});
      } catch {
        // Without Web Audio the clip still plays; only the meter stays flat.
        context = null;
        analyser = null;
      }
      const send = (lines: ClipSegment[]) => {
        for (const line of lines) handlers.current.onLine(line);
        if (lines.length > 0) setState({ phase: "playing", sent: cue.sent, total: cue.total });
      };
      // Pausing fires one last time update; a stopped clip sends nothing.
      const check = () => {
        if (session.current?.audio !== audio) return;
        send(cue.due(audio.currentTime));
      };
      const samples = new Float32Array(1024);
      const meter = () => {
        const current = session.current;
        if (current === null || current.audio !== audio) return;
        if (analyser !== null) {
          analyser.getFloatTimeDomainData(samples);
          handlers.current.onLevel?.(rmsOf(samples));
        }
        current.frame = requestAnimationFrame(meter);
      };
      audio.addEventListener("timeupdate", check);
      audio.addEventListener("ended", () => {
        if (session.current?.audio !== audio) return;
        send(cue.rest());
        end("ended");
      });
      audio.addEventListener("error", () => {
        if (session.current?.audio === audio) end("error");
      });
      session.current = { audio, context, timer: setInterval(check, CHECK_MS), frame: 0 };
      setState({ phase: "playing", sent: 0, total: cue.total });
      audio.play().then(
        () => {
          if (session.current?.audio === audio) session.current.frame = requestAnimationFrame(meter);
        },
        () => {
          if (session.current?.audio === audio) end("error");
        },
      );
    },
    [end],
  );

  useEffect(() => () => end("idle"), [end]);

  return { state, play, stop };
}
