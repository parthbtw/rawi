"use client";

import { useEffect, useState } from "react";
import { Banner, Button } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { LiveCaptioner, LiveSnapshot } from "@/lib/live";
import { minutesBeforeStop } from "@/lib/majlis/hostLimit";
import styles from "./Host.module.css";

type Props = {
  live: LiveCaptioner;
  snapshot: LiveSnapshot;
  // Not connected to the speech model: placeholder lines are sent.
  practice: boolean;
  // Stops the recorded clip before the microphone starts.
  onBeforeStart: () => void;
};

const RUNNING = new Set(["starting", "listening", "interrupted", "stopping"]);
// Practice mode never uses the speech model, so it never says the model is
// ready or waking.
const MODEL_ACTIVITIES = new Set(["ready", "waking"]);

/** The microphone as the source: start, stop, and what the engine is doing. */
export function MicPanel({ live, snapshot, practice, onBeforeStart }: Props) {
  const { t, plural } = useLanguage();
  const running = RUNNING.has(snapshot.state);
  const minutesLeft = useMinutesBeforeStop(live, running);
  const activity = practice && MODEL_ACTIVITIES.has(snapshot.activity) ? "off" : snapshot.activity;
  const start = () => {
    onBeforeStart();
    // Started inside the tap itself: iPhone Safari keeps audio silent
    // otherwise.
    void live.start();
  };
  return (
    <div className={styles.panel}>
      {practice ? <Banner tone="info">{t.majlis.practiceMode}</Banner> : null}
      <p className={styles.activity} role="status" data-activity={activity}>
        {t.majlis.activity[activity]}
      </p>
      {snapshot.state === "error" && snapshot.error !== null ? (
        <Banner tone="error">{t.majlis.micErrors[snapshot.error]}</Banner>
      ) : null}
      {minutesLeft !== null ? <Banner tone="info">{plural(t.majlis.stopsSoon, minutesLeft)}</Banner> : null}
      {!running && snapshot.endedBy === "max_length" ? <Banner tone="info">{t.majlis.stoppedAtLimit}</Banner> : null}
      {snapshot.needsTap ? (
        <Banner tone="offline" action={{ label: t.majlis.resume, onClick: () => void live.resume() }}>
          {t.majlis.needsTap}
        </Banner>
      ) : null}
      <div className={styles.panelActions}>
        {running ? (
          <Button variant="dark" icon="stop" onClick={() => void live.stop()} disabled={snapshot.state === "stopping"}>
            {t.majlis.stopListening}
          </Button>
        ) : (
          <Button variant="dark" icon="mic" onClick={start}>
            {t.majlis.startListening}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Minutes left before the microphone stops at the host's limit, checked
 * every second while it runs; null when no warning is due.
 */
function useMinutesBeforeStop(live: LiveCaptioner, running: boolean): number | null {
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    if (!running) return;
    const check = () => setMinutes(minutesBeforeStop(live.getElapsed()));
    check();
    const timer = window.setInterval(check, 1000);
    return () => {
      window.clearInterval(timer);
      setMinutes(null);
    };
  }, [live, running]);
  return running ? minutes : null;
}
