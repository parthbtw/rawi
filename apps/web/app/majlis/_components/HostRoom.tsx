"use client";

import { useState, useSyncExternalStore } from "react";
import { ErrorState } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { useHydrated } from "@/lib/majlis/clientOnly";
import { type HostRecord, hostRoomsSnapshot, serverHostRooms, subscribeDevice } from "@/lib/majlis/device";
import { HostConsole } from "./HostConsole";
import { MajlisLoading } from "./Loading";
import styles from "./Host.module.css";

type Props = {
  roomId: string;
  asrUrl: string | null;
  practice: boolean;
};

/**
 * The host page reads the room's host token from this device. Another
 * device, or a browser that cleared its storage, cannot send lines.
 */
export function HostRoom({ roomId, asrUrl, practice }: Props) {
  const { t } = useLanguage();
  const hydrated = useHydrated();
  const rooms = useSyncExternalStore(subscribeDevice, hostRoomsSnapshot, serverHostRooms);
  const record = rooms.find((room) => room.roomId === roomId) ?? null;

  // The console forgets a deleted room on this device; it keeps the token
  // it started with so it can say what happened.
  const [held, setHeld] = useState<HostRecord | null>(null);
  if (record !== null && (held === null || held.roomId !== record.roomId || held.token !== record.token)) {
    setHeld(record);
  }
  const shown = record ?? (held !== null && held.roomId === roomId ? held : null);

  if (!hydrated) return <MajlisLoading />;
  if (shown === null) {
    return (
      <main className={styles.goneScreen}>
        <ErrorState
          title={t.majlis.noHostTitle}
          text={t.majlis.noHostText}
          action={{ label: t.majlis.start, href: "/majlis/new" }}
        />
      </main>
    );
  }
  return (
    <HostConsole
      key={`${shown.roomId}:${shown.token}`}
      roomId={shown.roomId}
      token={shown.token}
      code={shown.code}
      title={shown.title}
      stageLang={shown.stageLang}
      asrUrl={asrUrl}
      practice={practice}
    />
  );
}
