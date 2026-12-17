"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Backdrop,
  type BackdropHandle,
  Banner,
  ErrorState,
  Icon,
  Mark,
  type MarkHandle,
  RollingNumber,
  Segmented,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { savedCaptionsTransport, useLiveCaptioner, useLiveSnapshot, useLoudness } from "@/lib/live";
import { createMajlisApi } from "@/lib/majlis/client";
import { forgetHostRoom } from "@/lib/majlis/device";
import { groundLoudness } from "@/lib/majlis/hostGround";
import { HOST_MAX_SECONDS } from "@/lib/majlis/hostLimit";
import { useClipPlayer } from "@/lib/majlis/useClipPlayer";
import { useHostRoom } from "@/lib/majlis/useHostRoom";
import { useHostSender } from "@/lib/majlis/useHostSender";
import { ClipPanel } from "./ClipPanel";
import { HostQuestions } from "./HostQuestions";
import { JoinCard } from "./JoinCard";
import { MicPanel } from "./MicPanel";
import { RoomPanel } from "./RoomPanel";
import { SentLines } from "./SentLines";
import styles from "./Host.module.css";

type Props = {
  roomId: string;
  token: string;
  code: string | null;
  title: string | null;
  stageLang: string;
  asrUrl: string | null;
  // Not connected to the speech model (a preview build, or no address).
  practice: boolean;
};

type Source = "mic" | "clip";

/**
 * The host's page for a running room: how people join, the source of the
 * captions (the microphone, or the prepared clip as the backup), what went
 * to the room, the visitors' questions and the room's controls.
 */
export function HostConsole({ roomId, token, code, title, stageLang, asrUrl, practice }: Props) {
  const { t, plural } = useLanguage();
  const api = useMemo(() => createMajlisApi(), []);
  const { view, gone, act, decide } = useHostRoom(api, roomId, token);
  const meter = useRef<MarkHandle>(null);
  // The header's gradient follows the same voice as the meter, its glow
  // capped so the header's text stays readable.
  const ground = useRef<BackdropHandle>(null);

  const room = view?.room ?? null;
  // Lines go to the room in order, at the pace the server asks for, and
  // again after the host opens an ended room again.
  const { senderState, sent, push } = useHostSender(api, roomId, token, room?.status ?? null);

  // The microphone, through the live caption engine. A gathering can last
  // longer than a Listen session: it stops by itself only after 2 hours,
  // with a warning first (lib/majlis/hostLimit.ts), and never for a pause.
  const [transport] = useState(() => (practice ? savedCaptionsTransport() : undefined));
  const live = useLiveCaptioner({
    asrUrl: practice ? null : asrUrl,
    transport,
    maxSeconds: HOST_MAX_SECONDS,
    quietStopSeconds: null,
  });
  const snapshot = useLiveSnapshot(live);
  useEffect(
    () =>
      live.onLine((line) => {
        push({ ar: line.text, src: "mic", start: line.start, end: line.end });
      }),
    [live, push],
  );
  useLoudness(live, (frame) => {
    meter.current?.setLoudness(frame.rms);
    ground.current?.setLoudness(groundLoudness(frame.rms));
  });

  // The prepared clip, the backup for the day.
  const player = useClipPlayer({
    onLine: (line) => push({ ar: line.text, src: "clip", start: line.start, end: line.end }),
    onLevel: (rms) => {
      meter.current?.setLoudness(rms);
      ground.current?.setLoudness(groundLoudness(rms));
    },
  });

  const listening = snapshot.state === "listening" || snapshot.state === "starting";
  const onAir = listening || player.state.phase === "playing";
  // Off air, the meter lies flat and the gradient's glow goes out.
  useEffect(() => {
    if (onAir) return;
    meter.current?.setLoudness(0);
    ground.current?.setLoudness(0);
  }, [onAir]);

  const [source, setSource] = useState<Source>("mic");
  // Wake the speech model as the microphone panel opens; the clip does not
  // need it.
  useEffect(() => {
    if (source === "mic") live.warmUp();
  }, [live, source]);

  useEffect(() => {
    if (gone === "deleted" || gone === "not_found") forgetHostRoom(roomId);
  }, [gone, roomId]);

  if (gone !== null) {
    return (
      <main className={styles.goneScreen}>
        <ErrorState
          title={gone === "forbidden" ? t.majlis.noHostTitle : t.majlis.roomGone}
          text={gone === "forbidden" ? t.majlis.noHostText : undefined}
          action={{ label: t.majlis.start, href: "/majlis/new" }}
        />
      </main>
    );
  }

  const phones = room?.phones ?? senderState?.phones ?? 0;
  const shownTitle = (room?.title ?? title)?.trim() || t.majlis.roomWithCode.replace("{code}", room?.code ?? code ?? "");

  return (
    <main className={styles.screen}>
      <header className={`${styles.header} on-dark`}>
        <Backdrop gradient="homeTop" alive={onAir} ref={ground} className={styles.headerGround} />
        <span className={styles.meter}>
          <Mark width={44} state="meter" ref={meter} decorative />
        </span>
        <div className={styles.headerText}>
          <p className={styles.kicker}>
            {t.majlis.host}
            {room?.status === "open" ? (
              <span className={styles.liveTag}>
                <span className={styles.liveDot} aria-hidden="true" />
                {t.majlis.live}
              </span>
            ) : null}
          </p>
          <h1 className={styles.title} dir="auto">
            {shownTitle}
          </h1>
        </div>
        <p className={styles.phones}>
          <Icon name="phone" size={15} />
          <RollingNumber value={phones} rollIn={false} label={plural(t.majlis.phones, phones)} />
        </p>
      </header>

      <div className={styles.columns}>
        <div className={styles.column}>
          <JoinCard
            code={room?.code ?? code}
            codeExpiresAt={room?.code_expires_at ?? null}
            roomId={roomId}
            stageLang={stageLang}
          />
          <section className={styles.card} aria-labelledby="majlis-source">
            <h2 id="majlis-source" className={styles.cardTitle}>
              {t.majlis.source}
            </h2>
            <Segmented
              label={t.majlis.source}
              options={[
                { value: "mic", label: t.majlis.microphone },
                { value: "clip", label: t.majlis.recordedClip },
              ]}
              value={source}
              onChange={(next) => setSource(next as Source)}
            />
            <div hidden={source !== "mic"}>
              <MicPanel live={live} snapshot={snapshot} practice={practice} onBeforeStart={player.stop} />
            </div>
            <div hidden={source !== "clip"}>
              <ClipPanel
                api={api}
                roomId={roomId}
                token={token}
                asrUrl={asrUrl}
                practice={practice}
                player={player}
                onBeforePlay={() => {
                  if (listening) void live.stop();
                }}
              />
            </div>
          </section>
        </div>
        <div className={styles.column}>
          <SentLines lines={sent} sender={senderState} lang={stageLang} />
          <HostQuestions questions={view?.questions ?? []} decide={decide} />
          {room !== null ? <RoomPanel room={room} act={act} /> : null}
          {room === null ? <Banner tone="waking">{t.common.loading}</Banner> : null}
        </div>
      </div>
    </main>
  );
}
