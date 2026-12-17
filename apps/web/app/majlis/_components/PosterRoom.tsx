"use client";

import { type ReactNode, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { Banner, Button, ErrorState, IconButton } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { createMajlisApi, type MajlisApi, MajlisApiError } from "@/lib/majlis/client";
import { subscribeNothing, useHydrated } from "@/lib/majlis/clientOnly";
import { hostRoomsSnapshot, serverHostRooms, subscribeDevice } from "@/lib/majlis/device";
import { hostPath, joinUrl, shortJoinAddress } from "@/lib/majlis/joinLink";
import { codeEndsAt, formatCodeEnd, POSTER_TITLE_MAX, posterTitle } from "@/lib/majlis/poster";
import type { MajlisHostRoom } from "@/lib/majlis/types";
import { MajlisLoading } from "./Loading";
import { PosterSheet } from "./PosterSheet";
import styles from "./Poster.module.css";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; room: MajlisHostRoom; end: Date | null }
  | { kind: "forbidden" }
  | { kind: "gone" }
  | { kind: "failed" };

function failure(error: unknown): Load {
  if (error instanceof MajlisApiError) {
    if (error.status === 401 || error.status === 403) return { kind: "forbidden" };
    if (error.code === "room_not_found" || error.code === "not_found") return { kind: "gone" };
  }
  return { kind: "failed" };
}

function currentOrigin(): string {
  return window.location.origin;
}

/**
 * The print page of a room's poster. Like the host page, it works only on
 * the device that started the room, which holds the host token. It reads
 * the room once and never opens the microphone, so it wakes nothing.
 */
export function PosterRoom({ roomId, api }: { roomId: string; api?: Pick<MajlisApi, "hostView"> }) {
  const { t } = useLanguage();
  const hydrated = useHydrated();
  const rooms = useSyncExternalStore(subscribeDevice, hostRoomsSnapshot, serverHostRooms);
  const record = rooms.find((room) => room.roomId === roomId) ?? null;

  if (!hydrated) return <MajlisLoading />;
  if (record === null) {
    return (
      <Gone roomId={roomId}>
        <ErrorState
          title={t.majlis.noHostTitle}
          text={t.majlis.noHostText}
          action={{ label: t.majlis.start, href: "/majlis/new" }}
        />
      </Gone>
    );
  }
  return <PosterLoader key={`${record.roomId}:${record.token}`} roomId={roomId} token={record.token} api={api} />;
}

function PosterLoader({ roomId, token, api }: { roomId: string; token: string; api?: Pick<MajlisApi, "hostView"> }) {
  const { t } = useLanguage();
  const client = useMemo(() => api ?? createMajlisApi(), [api]);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    client.hostView(roomId, token).then(
      (view) => {
        if (!stopped)
          setLoad({
            kind: "ready",
            room: view.room,
            end: codeEndsAt(view.room, new Date()),
          });
      },
      (error: unknown) => {
        if (!stopped) setLoad(failure(error));
      },
    );
    return () => {
      stopped = true;
    };
  }, [client, roomId, token, attempt]);

  switch (load.kind) {
    case "loading":
      return <MajlisLoading />;
    case "forbidden":
      return (
        <Gone roomId={roomId}>
          <ErrorState
            title={t.majlis.noHostTitle}
            text={t.majlis.noHostText}
            action={{ label: t.majlis.start, href: "/majlis/new" }}
          />
        </Gone>
      );
    case "gone":
      return (
        <Gone roomId={roomId}>
          <ErrorState title={t.majlis.roomGone} action={{ label: t.majlis.start, href: "/majlis/new" }} />
        </Gone>
      );
    case "failed":
      return (
        <Gone roomId={roomId}>
          <ErrorState
            title={t.common.error}
            action={{
              label: t.common.tryAgain,
              onClick: () => {
                setLoad({ kind: "loading" });
                setAttempt((count) => count + 1);
              },
            }}
          />
        </Gone>
      );
    case "ready":
      if (load.end === null || load.room.code === null) {
        // The code is gone, so a poster would lead nowhere.
        return (
          <Gone roomId={roomId}>
            <ErrorState title={t.majlis.posterCodeGone} action={{ label: t.majlis.start, href: "/majlis/new" }} />
          </Gone>
        );
      }
      return <PosterScreen roomId={roomId} room={load.room} code={load.room.code} end={load.end} />;
  }
}

/** A page with only the way back to the host page and a message. */
function Gone({ roomId, children }: { roomId: string; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <IconButton name="back" label={t.common.back} href={hostPath(roomId)} tone="onLight" />
      </div>
      <main className={styles.goneMain}>{children}</main>
    </div>
  );
}

function PosterScreen({ roomId, room, code, end }: { roomId: string; room: MajlisHostRoom; code: string; end: Date }) {
  const { t, lang } = useLanguage();
  const origin = useSyncExternalStore(subscribeNothing, currentOrigin, () => "");
  // Starts from the room's own name; what the host types here is printed,
  // never stored.
  const [typed, setTyped] = useState(() => posterTitle(room.title));
  const fieldId = useId();
  const until = { en: formatCodeEnd(end, "en"), ar: formatCodeEnd(end, "ar") };

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <IconButton name="back" label={t.common.back} href={hostPath(roomId)} tone="onLight" />
      </div>
      <main className={styles.main}>
        <div className={styles.controls}>
          <header className={styles.intro}>
            <h1 className="type-title-1">{t.majlis.printPoster}</h1>
            <p className={styles.soft}>{t.majlis.posterIntro}</p>
          </header>
          {room.status === "ended" ? <Banner tone="info">{t.majlis.posterEnded}</Banner> : null}
          <div className={styles.field}>
            <label className={styles.label} htmlFor={fieldId}>
              {t.majlis.posterTitleLabel}
            </label>
            <input
              id={fieldId}
              className={styles.input}
              type="text"
              value={typed}
              maxLength={POSTER_TITLE_MAX}
              dir="auto"
              autoComplete="off"
              aria-describedby={`${fieldId}-hint`}
              onChange={(event) => setTyped(event.target.value)}
            />
            <p id={`${fieldId}-hint`} className={styles.hint}>
              {t.majlis.posterTitleHint}
            </p>
          </div>
          <p className={styles.hint}>{t.majlis.codeEndsAt.replace("{time}", until[lang])}</p>
          <div className={styles.actions}>
            <Button variant="dark" icon="download" disabled={origin === ""} onClick={() => window.print()}>
              {t.majlis.posterPrint}
            </Button>
          </div>
        </div>
        <div className={styles.paperBox}>
          <div className={styles.paper}>
            {origin !== "" ? (
              <PosterSheet
                title={posterTitle(typed)}
                code={code}
                url={joinUrl(origin, code)}
                address={shortJoinAddress(origin)}
                until={until}
                label={t.majlis.posterSheet}
              />
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
