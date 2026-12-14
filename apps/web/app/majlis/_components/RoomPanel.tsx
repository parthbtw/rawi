"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { formatUsd, nativeName } from "@/lib/majlis/display";
import { ARABIC_ONLY } from "@/lib/majlis/languages";
import type { HostAction, MajlisHostRoom } from "@/lib/majlis/types";
import styles from "./Host.module.css";

type Props = {
  room: MajlisHostRoom;
  act: (action: HostAction) => Promise<boolean>;
};

/**
 * The room itself: languages read now, translation spending against the
 * room's cap, and end, keep or delete. Deleting asks once more.
 */
export function RoomPanel({ room, act }: Props) {
  const { t, lang } = useLanguage();
  const [busy, setBusy] = useState<HostAction | null>(null);
  const [confirm, setConfirm] = useState(false);
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-AE", {
        weekday: "long",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [lang],
  );

  const run = async (action: HostAction) => {
    setBusy(action);
    await act(action);
    setBusy(null);
    setConfirm(false);
  };

  return (
    <section className={styles.card} aria-labelledby="majlis-room">
      <h2 id="majlis-room" className={styles.cardTitle}>
        {t.majlis.room}
      </h2>
      <div className={styles.facts}>
        <p className={styles.factLabel}>{t.majlis.inUse}</p>
        <p className={styles.chips}>
          {[ARABIC_ONLY, ...room.langs].map((code) => (
            <span key={code} className={styles.chip} lang={code}>
              {nativeName(code)}
            </span>
          ))}
        </p>
        <p className={styles.spending}>
          {t.majlis.spending
            .replace("{spent}", formatUsd(room.spent_micro_usd))
            .replace("{cap}", formatUsd(room.cap_micro_usd))}
        </p>
      </div>
      <p className={styles.hint}>
        {room.status === "ended"
          ? t.majlis.endedNote
          : room.saved || room.expires_at === null
            ? t.majlis.kept
            : t.majlis.expires.replace("{time}", format.format(new Date(room.expires_at)))}
      </p>
      <div className={styles.panelActions}>
        {room.status === "open" ? (
          <Button variant="dark" icon="stop" loading={busy === "end"} onClick={() => void run("end")}>
            {t.majlis.endRoom}
          </Button>
        ) : (
          <Button variant="dark" icon="play" loading={busy === "reopen"} onClick={() => void run("reopen")}>
            {t.majlis.reopenRoom}
          </Button>
        )}
        {room.saved ? (
          <Button variant="textDark" loading={busy === "unsave"} onClick={() => void run("unsave")}>
            {t.majlis.dropCaptions}
          </Button>
        ) : (
          <Button variant="textDark" icon="download" loading={busy === "save"} onClick={() => void run("save")}>
            {t.majlis.keepCaptions}
          </Button>
        )}
      </div>
      {confirm ? (
        <div className={styles.confirm} role="alertdialog" aria-labelledby="majlis-delete">
          <p id="majlis-delete">{t.majlis.deleteConfirm}</p>
          <div className={styles.panelActions}>
            <Button variant="dark" icon="trash" loading={busy === "delete"} onClick={() => void run("delete")}>
              {t.majlis.deleteYes}
            </Button>
            <Button variant="textDark" onClick={() => setConfirm(false)}>
              {t.majlis.deleteNo}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="textDark" icon="trash" onClick={() => setConfirm(true)}>
          {t.majlis.deleteRoom}
        </Button>
      )}
    </section>
  );
}
