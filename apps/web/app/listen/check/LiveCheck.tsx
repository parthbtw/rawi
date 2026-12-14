"use client";

// The controls and readouts of the live captions check page. Plain on
// purpose: the Listen screen gets its design later.

import { useEffect, useRef, useState } from "react";
import {
  QUIET_STOP_SECONDS,
  SAVED_CAPTIONS_MODEL_ID,
  SESSION_LIMIT_SECONDS,
  savedCaptionsTransport,
  useLiveCaptioner,
  useLiveSnapshot,
  watchMicrophonePermission,
  type LiveActivity,
  type LiveErrorCode,
  type LiveSnapshot,
  type MicrophoneOptions,
  type MicrophonePermission,
  type PieceReport,
  type ServiceStatus,
  type WakeLockState,
} from "@/lib/live";

const ERRORS: Record<LiveErrorCode, string> = {
  permission_denied:
    "The microphone is blocked for this site. On iPhone: tap the Page Menu button at the left of the address bar, tap More, and under Website Settings set Microphone to Allow. Or open Settings, then Apps, then Safari, then Microphone. Then reload this page.",
  no_microphone: "No microphone was found on this device.",
  microphone_busy: "Another app or a call is using the microphone. End it and try again.",
  insecure_context: "The microphone works only on an https address.",
  unsupported: "This browser cannot record audio here. Try Safari or Chrome.",
  audio_failed: "The audio could not start. Reload the page and try again.",
  clip_unreadable: "This browser cannot play that file. Try a WAV, MP3 or M4A file.",
  no_service: "This build has no speech service address (NEXT_PUBLIC_ASR_URL).",
};

const SERVICE: Record<ServiceStatus, string> = {
  idle: "not asked yet",
  waking: "waking the speech model; the first wake can take a few minutes",
  ready: "ready",
  offline: "no connection; captions follow when it is back",
  unreachable: "the speech service does not answer; trying again",
  unavailable: "the speech model cannot load right now; trying again",
};

const STATE: Record<LiveSnapshot["state"], string> = {
  idle: "Not started",
  starting: "Starting the microphone",
  listening: "Listening",
  interrupted: "Paused by the phone",
  stopping: "Stopped; the last captions are on their way",
  stopped: "Stopped",
  error: "Could not start",
};

const ACTIVITY: Record<LiveActivity, string> = {
  off: "off",
  ready: "ready: the model is awake",
  waking: "waking the model",
  starting: "starting",
  listening: "listening, quiet",
  hearing: "hearing someone speak",
  captioning: "captioning",
  paused: "paused by the phone",
  no_connection: "no connection to the speech service",
  finishing: "finishing the last captions",
  error: "error",
};

const PERMISSION: Record<MicrophonePermission, string> = {
  granted: "allowed",
  prompt: "the browser will ask",
  denied: "blocked for this site",
  unknown: "unknown in this browser",
};

const WAKE_LOCK: Record<WakeLockState, string | null> = {
  off: null,
  on: "The screen stays on while listening.",
  unsupported: "This browser cannot keep the screen on. Touch the screen now and then.",
  refused:
    "The browser did not keep the screen on (low power mode?). It asks again at your next tap; until then, touch the screen now and then.",
};

const PROCESSING_OFF: MicrophoneOptions = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

function minutes(seconds: number): string {
  const count = Math.round(seconds / 60);
  return `${count} minute${count === 1 ? "" : "s"}`;
}

// Why a session stopped by itself, and how to go on.
const ENDED: Partial<Record<NonNullable<LiveSnapshot["endedBy"]>, string>> = {
  no_speech: `Stopped after ${minutes(QUIET_STOP_SECONDS)} without speech. Tap Start listening to go on.`,
  max_length: `Stopped at the ${minutes(SESSION_LIMIT_SECONDS)} limit for one session. Tap Start listening to go on.`,
};

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const CUT: Record<PieceReport["reason"], string> = {
  pause: "pause",
  long: "length limit",
  end: "stop",
};

function inSeconds(ms: number | null): string {
  return ms === null ? "-" : (ms / 1000).toFixed(2);
}

// The numbers Parth can paste into the chat.
function report(snapshot: LiveSnapshot, processingOff: boolean): string {
  return JSON.stringify(
    {
      when: new Date().toISOString(),
      device: typeof navigator === "undefined" ? "" : navigator.userAgent,
      voiceProcessing: processingOff ? "off" : "browser default",
      capture: snapshot.captureKind,
      model: snapshot.modelId,
      delay: snapshot.delay,
      pieces: snapshot.pieces,
      missed: snapshot.missed.length,
    },
    null,
    1,
  );
}

function PieceRow({ piece }: { piece: PieceReport }) {
  return (
    <tr data-testid="live-piece">
      <td className="pr-2">{piece.piece + 1}</td>
      <td className="pr-2">{CUT[piece.reason]}</td>
      <td className="pr-2">{piece.seconds.toFixed(1)}</td>
      <td className="pr-2">{inSeconds(piece.pauseWaitMs)}</td>
      <td className="pr-2">{inSeconds(piece.queueMs)}</td>
      <td className="pr-2">{inSeconds(piece.requestMs)}</td>
      <td className="pr-2 font-bold">
        {inSeconds(piece.delayMs)}
        {piece.waited ? " (waited)" : ""}
      </td>
      <td>{piece.attempts}</td>
    </tr>
  );
}

type LiveCheckProps = {
  asrUrl: string | null;
  // Start with saved captions: on preview builds, which the speech service
  // does not answer, and where no service address is set.
  savedByDefault: boolean;
};

export function LiveCheck({ asrUrl, savedByDefault }: LiveCheckProps) {
  const [saved, setSaved] = useState(savedByDefault);
  // A new engine for each choice: an engine reads its options once.
  return (
    <LiveSession
      key={saved ? "saved" : "service"}
      asrUrl={asrUrl}
      saved={saved}
      onSavedChange={setSaved}
    />
  );
}

type LiveSessionProps = {
  asrUrl: string | null;
  saved: boolean;
  onSavedChange(saved: boolean): void;
};

function LiveSession({ asrUrl, saved, onSavedChange }: LiveSessionProps) {
  const [transport] = useState(() => (saved ? savedCaptionsTransport() : undefined));
  const captioner = useLiveCaptioner({ asrUrl, transport });
  const snapshot = useLiveSnapshot(captioner);
  const [processingOff, setProcessingOff] = useState(false);
  const [clip, setClip] = useState<File | null>(null);
  const [playAloud, setPlayAloud] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [permission, setPermission] = useState<MicrophonePermission | null>(null);
  const meterRef = useRef<HTMLMeterElement>(null);
  const glowRef = useRef<HTMLMeterElement>(null);
  const levelRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const wakingRef = useRef<HTMLSpanElement>(null);

  useEffect(() => watchMicrophonePermission(setPermission), []);

  // The loudness and the clocks change every few milliseconds, so they are
  // written straight to the page once per animation frame.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const loudness = captioner.getLoudness();
      if (meterRef.current) meterRef.current.value = loudness.level;
      if (glowRef.current) glowRef.current.value = loudness.glow;
      if (levelRef.current) {
        levelRef.current.textContent = `voice ${loudness.db.toFixed(0)} dB, room ${loudness.roomDb.toFixed(0)} dB`;
      }
      if (timeRef.current) timeRef.current.textContent = clock(captioner.getElapsed());
      if (wakingRef.current) {
        const { service, serviceSince } = captioner.getSnapshot();
        wakingRef.current.textContent =
          service === "waking" && serviceSince !== null
            ? ` for ${clock((performance.now() - serviceSince) / 1000)}`
            : "";
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [captioner]);

  const { state, delay } = snapshot;
  const active = state === "starting" || state === "listening" || state === "interrupted";
  const busy = active || state === "stopping";
  const wakeLockNote = WAKE_LOCK[snapshot.wakeLock];

  const startMicrophone = () => {
    setCopied(null);
    void captioner.start({
      kind: "microphone",
      options: processingOff ? PROCESSING_OFF : undefined,
    });
  };

  const startClip = () => {
    if (!clip) return;
    setCopied(null);
    void captioner.start({ kind: "clip", audio: clip, playAloud });
  };

  const copyNumbers = async () => {
    const text = report(snapshot, processingOff);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied. Paste it into the chat.");
    } catch {
      setCopied("Copying is blocked here. Take a screenshot of the table instead.");
    }
  };

  return (
    <div className="mt-4 flex flex-col gap-4">
      <section aria-labelledby="controls-heading" className="flex flex-col gap-2">
        <h2 id="controls-heading" className="text-xl font-bold">
          Microphone
        </h2>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={processingOff}
            disabled={busy}
            onChange={(event) => setProcessingOff(event.target.checked)}
          />
          Turn off the browser&apos;s voice processing (echo, noise and volume)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={saved}
            disabled={busy}
            onChange={(event) => onSavedChange(event.target.checked)}
          />
          Use saved captions instead of the speech service
        </label>
        {saved ? (
          <p className="text-sm" data-testid="live-saved-note">
            Saved captions: the microphone, the cutting and the timing are real, but every phrase
            gets placeholder sentences, not what was said. Preview builds start this way because
            the speech service does not answer them.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 border px-3 disabled:opacity-50"
            onClick={startMicrophone}
            disabled={busy}
          >
            Start listening
          </button>
          <button
            type="button"
            className="min-h-11 border px-3 disabled:opacity-50"
            onClick={() => void captioner.stop()}
            disabled={!active}
          >
            Stop
          </button>
          {snapshot.needsTap ? (
            <button
              type="button"
              className="min-h-11 border px-3 font-bold"
              onClick={() => void captioner.resume()}
            >
              Tap to keep listening
            </button>
          ) : null}
          <button
            type="button"
            className="min-h-11 border px-3 disabled:opacity-50"
            onClick={() => captioner.warmUp()}
            disabled={busy || snapshot.service === "waking"}
          >
            Wake the speech model
          </button>
        </div>
        <p className="text-sm" data-testid="live-permission" data-permission={permission ?? ""}>
          Microphone permission: {permission === null ? "checking" : PERMISSION[permission]}
        </p>
        <label className="mt-2 block">
          Or caption a recorded clip as if it were the microphone:
          <input
            type="file"
            accept="audio/*"
            className="mt-1 block min-h-11 w-full"
            disabled={busy}
            onChange={(event) => setClip(event.target.files?.[0] ?? null)}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={playAloud}
            disabled={busy}
            onChange={(event) => setPlayAloud(event.target.checked)}
          />
          Play the clip aloud
        </label>
        <div>
          <button
            type="button"
            className="min-h-11 border px-3 disabled:opacity-50"
            onClick={startClip}
            disabled={busy || clip === null}
          >
            Caption the clip
          </button>
        </div>
      </section>

      <section aria-labelledby="status-heading" className="flex flex-col gap-1">
        <h2 id="status-heading" className="text-xl font-bold">
          Status
        </h2>
        <p>
          <span data-testid="live-state" data-state={state}>
            {STATE[state]}
          </span>
          {" · "}
          <span ref={timeRef}>0:00</span>
          {" · "}
          <span data-testid="live-activity" data-activity={snapshot.activity}>
            {ACTIVITY[snapshot.activity]}
          </span>
        </p>
        {snapshot.error ? (
          <p role="alert" className="font-bold" data-testid="live-error">
            {ERRORS[snapshot.error]}
          </p>
        ) : null}
        {state === "stopped" && snapshot.endedBy && ENDED[snapshot.endedBy] ? (
          <p role="status" className="font-bold" data-testid="live-ended">
            {ENDED[snapshot.endedBy]}
          </p>
        ) : null}
        <p data-testid="live-service" data-service={snapshot.service}>
          Speech service: {SERVICE[snapshot.service]}
          <span ref={wakingRef} />
          {snapshot.modelId === SAVED_CAPTIONS_MODEL_ID
            ? " (saved captions, not the speech model)"
            : snapshot.modelId
              ? ` (${snapshot.modelId})`
              : ""}
        </p>
        <label className="flex items-center gap-2">
          Voice
          <meter ref={meterRef} min={0} max={1} low={0.2} high={0.8} value={0} className="w-40" />
          <span ref={levelRef} className="text-xs" />
        </label>
        <label className="flex items-center gap-2">
          Glow
          <meter ref={glowRef} min={0} max={1} value={0} className="w-40" />
        </label>
        <p data-testid="live-speaking">
          {snapshot.phrase
            ? `Someone is talking (since ${clock(snapshot.phrase.start)})`
            : active
              ? "Quiet"
              : ""}
          {snapshot.pending.length > 0
            ? ` · captioning ${snapshot.pending.length} phrase${snapshot.pending.length === 1 ? "" : "s"}`
            : ""}
        </p>
        {snapshot.state === "interrupted" && !snapshot.needsTap ? (
          <p>The phone paused the microphone. Waiting for it to come back.</p>
        ) : null}
        {snapshot.noSignal ? (
          <p role="alert">The microphone sends only silence. Check that no other app is using it.</p>
        ) : null}
        {wakeLockNote ? <p className="text-sm">{wakeLockNote}</p> : null}
        {snapshot.captureKind ? (
          <p className="text-xs">Audio capture: {snapshot.captureKind}</p>
        ) : null}
      </section>

      <section aria-labelledby="captions-heading">
        <h2 id="captions-heading" className="text-xl font-bold">
          Captions
        </h2>
        {snapshot.lines.length === 0 ? <p className="text-sm">No captions yet.</p> : null}
        <ol className="mt-2 flex flex-col gap-2">
          {snapshot.lines.map((line) => (
            <li key={line.id} className="flex items-baseline gap-2">
              <span className="text-xs">{clock(line.start)}</span>
              <span dir="rtl" lang="ar" className="text-lg" data-testid="live-line">
                {line.text}
              </span>
            </li>
          ))}
        </ol>
        {snapshot.missed.length > 0 ? (
          <p role="alert" className="mt-2 text-sm">
            {snapshot.missed.length} phrase{snapshot.missed.length === 1 ? "" : "s"} could not be
            captioned ({snapshot.missed.map((phrase) => phrase.reason).join(", ")}).
          </p>
        ) : null}
      </section>

      <section aria-labelledby="delay-heading">
        <h2 id="delay-heading" className="text-xl font-bold">
          Delay after each phrase
        </h2>
        <p className="text-sm">
          Seconds from the end of a phrase to its caption on screen. Phrases that waited for the
          model to wake or for the connection are marked and left out of the summary.
        </p>
        <p data-testid="live-delay" data-count={delay.count}>
          Typical {inSeconds(delay.medianMs)} s · slowest 1 in 10 {inSeconds(delay.p90Ms)} s ·
          slowest {inSeconds(delay.maxMs)} s · {delay.count} phrase{delay.count === 1 ? "" : "s"}
          {delay.waited > 0 ? ` · ${delay.waited} waited` : ""}
        </p>
        <p className="text-sm">
          Typical parts: pause {inSeconds(delay.medianPauseWaitMs)} s, queue{" "}
          {inSeconds(delay.medianQueueMs)} s, request {inSeconds(delay.medianRequestMs)} s.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="text-sm">
            <thead>
              <tr className="text-left">
                <th className="pr-2">Phrase</th>
                <th className="pr-2">Cut by</th>
                <th className="pr-2">Audio</th>
                <th className="pr-2">Pause</th>
                <th className="pr-2">Queue</th>
                <th className="pr-2">Request</th>
                <th className="pr-2">Total</th>
                <th>Tries</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.pieces.map((piece) => (
                <PieceRow key={piece.piece} piece={piece} />
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="mt-2 min-h-11 border px-3 disabled:opacity-50"
          onClick={() => void copyNumbers()}
          disabled={snapshot.pieces.length === 0}
        >
          Copy the numbers
        </button>
        {copied ? <p className="text-sm">{copied}</p> : null}
      </section>
    </div>
  );
}
