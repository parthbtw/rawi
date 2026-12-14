"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FloatingPill, type MarkHandle, Toast } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { Strings } from "@/i18n/strings.en";
import { firstReady, hrefOf, SCREENS, type ScreenId } from "@/lib/app/screens";
import {
  handOverRecording,
  type LiveSnapshot,
  savedCaptionsTransport,
  useLiveCaptioner,
  useLiveSnapshot,
  useLoudness,
} from "@/lib/live";
import styles from "./HomePill.module.css";

// The floating pill on Home. Once Listen and the screen a recording goes to
// are finished, the mark in the middle is a recorder: a tap grows it in
// place into the voice meter, the time and Stop (brief Part 4, item 10).
// On Stop the recording, with its captions, is handed to the next screen
// through lib/live/handoff.ts. Until then the mark links to a screen, as
// before.

// Where a recording made in the pill goes when it stops. The Voice card
// maker takes it as it opens and goes straight to checking it. Listen does
// not take a recording yet; once it does, this can name it instead.
export const RECORDING_GOES_TO: ScreenId = "voiceCardNew";

// A Voice card holds one minute, so the recorder stops there by itself.
export const RECORDER_MAX_SECONDS = 60;

// How long a reason the recorder could not start stays above the pill.
export const PROBLEM_SHOWN_MS = 6000;

// A recording stopped within its first second is dropped: the person
// changed their mind, and a Voice card needs at least a second.
export const RECORDER_MIN_SECONDS = 1;

const CLOCK_EVERY_MS = 250;

/** Whether the mark records in place: Listen and the next screen are finished. */
export function recorderReady(): boolean {
  return hrefOf("listen") !== null && hrefOf(RECORDING_GOES_TO) !== null;
}

type HomePillProps = {
  /** Base address of the speech service, from NEXT_PUBLIC_ASR_URL. */
  asrUrl: string | null;
  /** Placeholder captions instead of the speech service, as on preview builds. */
  savedCaptions: boolean;
};

export function HomePill(props: HomePillProps) {
  return recorderReady() ? <RecorderPill {...props} /> : <LinkPill />;
}

function LinkPill() {
  const { t } = useLanguage();
  return (
    <FloatingPill
      label={t.pill.navigation}
      homeLabel={t.pill.home}
      recordLabel={t.pill.record}
      moreLabel={t.pill.more}
      homeHref="/home"
      recordHref={firstReady("listen", "clip")}
      moreHref={hrefOf("more") ?? undefined}
      current="home"
    />
  );
}

/** The words above the pill for what the recorder is doing, or null. */
export function recorderNote(snapshot: LiveSnapshot, listen: Strings["listen"]): string | null {
  switch (snapshot.state) {
    case "starting":
      return listen.status.starting;
    case "stopping":
      return listen.status.finishing;
    case "error":
      return snapshot.error ? listen.errors[snapshot.error] : listen.status.error;
    case "interrupted":
      return listen.status.paused;
    case "listening":
      if (snapshot.noSignal) return listen.hint.noSignal;
      if (snapshot.activity === "no_connection") return listen.hint.noConnectionListening;
      if (snapshot.service === "waking") return listen.status.waking;
      return null;
    default:
      return null;
  }
}

function RecorderPill({ asrUrl, savedCaptions }: HomePillProps) {
  const { t, plural } = useLanguage();
  const router = useRouter();
  const [transport] = useState(() =>
    savedCaptions || asrUrl === null ? savedCaptionsTransport() : undefined,
  );
  // Home never wakes the speech model as it opens: only the tap on the mark
  // starts a session, which asks the model first.
  const live = useLiveCaptioner({
    asrUrl,
    transport,
    keepAudio: true,
    maxSeconds: RECORDER_MAX_SECONDS,
  });
  const snapshot = useLiveSnapshot(live);

  // The mark in the recorder follows the voice.
  const meter = useRef<MarkHandle>(null);
  useLoudness(live, (frame) => {
    meter.current?.setLoudness(frame.rms);
  });

  // A session started from this pill and not yet handed over.
  const session = useRef(false);
  // Leaving Home cancels the recording, so a page shown again never hands
  // over an old one.
  useEffect(
    () => () => {
      session.current = false;
    },
    [],
  );

  // The time runs while the microphone is open.
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (snapshot.state !== "listening") return;
    const tick = () => setSeconds(Math.min(Math.floor(live.getElapsed()), RECORDER_MAX_SECONDS));
    const clock = window.setInterval(tick, CLOCK_EVERY_MS);
    return () => window.clearInterval(clock);
  }, [snapshot.state, live]);

  // A call or a locked screen stopped the microphone and only a tap could
  // start it again: keep what was recorded and finish, as the Voice card
  // maker does.
  useEffect(() => {
    if (session.current && snapshot.needsTap) void live.stop();
  }, [snapshot.needsTap, live]);

  // Once the session has stopped (by Stop, at the minute, or after a long
  // quiet) and its last captions are in, the recording goes on.
  useEffect(() => {
    if (!session.current) return;
    if (snapshot.state === "error") {
      session.current = false;
      return;
    }
    if (snapshot.state !== "stopped") return;
    session.current = false;
    const audio = live.getRecording();
    if (audio === null || live.getElapsed() < RECORDER_MIN_SECONDS) return;
    handOverRecording({
      lines: snapshot.lines.map(({ id, start, end, text }) => ({ id, start, end, text })),
      audio,
      seconds: live.getElapsed(),
      modelId: snapshot.modelId,
      from: "home",
    });
    router.push(SCREENS[RECORDING_GOES_TO].href);
  }, [snapshot, live, router]);

  // A reason the recorder could not start shows for a while, then goes.
  // Each tap is a new attempt, so its own problem shows again.
  const [attempt, setAttempt] = useState(0);
  const [problemGone, setProblemGone] = useState(-1);
  useEffect(() => {
    if (snapshot.state !== "error") return;
    const timer = window.setTimeout(() => setProblemGone(attempt), PROBLEM_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [snapshot.state, attempt]);
  const note =
    snapshot.state === "error" && problemGone === attempt ? null : recorderNote(snapshot, t.listen);

  const record = () => {
    // Straight from the tap: iPhone Safari keeps audio silent otherwise.
    session.current = true;
    setSeconds(0);
    setAttempt((n) => n + 1);
    void live.start();
  };

  const recording =
    snapshot.state === "starting" ||
    snapshot.state === "listening" ||
    snapshot.state === "interrupted" ||
    snapshot.state === "stopping";
  // Waiting for the microphone to open, or for the last captions after Stop:
  // the mark folds and unfolds and Stop takes no taps.
  const busy = snapshot.state === "starting" || snapshot.state === "stopping";

  // The mark goes inert while it records, which drops the focus. A keyboard
  // user who started the recorder lands on Stop, and back on the mark when
  // the recorder closes without going on.
  const box = useRef<HTMLDivElement>(null);
  const wasRecording = useRef(recording);
  useEffect(() => {
    const pill = box.current;
    if (!pill || wasRecording.current === recording) return;
    wasRecording.current = recording;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && !pill.contains(focused)) return;
    const target = recording
      ? pill.querySelector<HTMLElement>(`button[aria-label="${CSS.escape(t.pill.stopRecording)}"]`)
      : pill.querySelector<HTMLElement>("nav button:not([aria-label])");
    if (target && target !== focused) target.focus();
  }, [recording, t.pill.stopRecording]);

  return (
    <div ref={box} className={styles.contents}>
      <Toast open={note !== null}>{note}</Toast>
      <FloatingPill
        label={t.pill.navigation}
        homeLabel={t.pill.home}
        recordLabel={t.pill.record}
        moreLabel={t.pill.more}
        homeHref="/home"
        onRecord={record}
        moreHref={hrefOf("more") ?? undefined}
        current="home"
        recording={
          recording
            ? {
                seconds,
                onStop: () => void live.stop(),
                stopLabel: t.pill.stopRecording,
                timerLabel: plural(t.pill.recordingFor, seconds),
                busy,
              }
            : null
        }
        meterRef={meter}
      />
    </div>
  );
}
