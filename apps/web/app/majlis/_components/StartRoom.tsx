"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useMemo, useState, useSyncExternalStore } from "react";
import { Banner, Button, ChoiceGroup, IconButton, ListGroup, ListRow } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { createMajlisApi, MajlisApiError } from "@/lib/majlis/client";
import { useHydrated } from "@/lib/majlis/clientOnly";
import { hostRoomsSnapshot, saveHostRoom, serverHostRooms, subscribeDevice } from "@/lib/majlis/device";
import { languageOptions } from "@/lib/majlis/display";
import { hostPath } from "@/lib/majlis/joinLink";
import { ARABIC_ONLY } from "@/lib/majlis/languages";
import { MAX_TITLE_CHARS } from "@/lib/majlis/limits";
import styles from "./StartRoom.module.css";

type StartErrorKey = "too_many_rooms" | "rate_limited" | "majlis_unavailable" | "network" | "fallback";

function startError(error: unknown): StartErrorKey {
  if (!(error instanceof MajlisApiError)) return "fallback";
  if (
    error.code === "too_many_rooms" ||
    error.code === "rate_limited" ||
    error.code === "majlis_unavailable" ||
    error.code === "network"
  ) {
    return error.code;
  }
  return "fallback";
}

/**
 * /majlis/new: name the gathering, pick the line under the Arabic on the
 * big screen, and start. The host token stays in this browser.
 */
export function StartRoom() {
  const { t, lang: uiLang } = useLanguage();
  const router = useRouter();
  const api = useMemo(() => createMajlisApi(), []);
  const titleId = useId();
  const [title, setTitle] = useState("");
  const [stageLang, setStageLang] = useState("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StartErrorKey | null>(null);
  const rooms = useSyncExternalStore(subscribeDevice, hostRoomsSnapshot, serverHostRooms);
  // Until the page has loaded, a tap on Start would send the plain form and
  // reload the page, losing the name. The button waits for the page instead.
  const hydrated = useHydrated();
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(uiLang === "ar" ? "ar-AE-u-nu-latn" : "en-AE", { weekday: "short", hour: "2-digit", minute: "2-digit" }),
    [uiLang],
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const name = title.trim();
      const answer = await api.createRoom({
        title: name === "" ? undefined : name,
        stage_langs: stageLang === ARABIC_ONLY ? [] : [stageLang],
      });
      saveHostRoom({
        roomId: answer.room.id,
        token: answer.host_token,
        code: answer.room.code,
        title: answer.room.title,
        nextSeq: 0,
        stageLang,
        createdAt: answer.room.created_at,
      });
      router.push(hostPath(answer.room.id));
    } catch (failure) {
      setError(startError(failure));
      setBusy(false);
    }
  };

  return (
    <main className={styles.screen}>
      <header className={styles.top}>
        <IconButton name="back" label={t.common.back} href="/majlis" />
        <h1 className={styles.title}>{t.majlis.newTitle}</h1>
        <span aria-hidden="true" />
      </header>
      <form className={styles.form} onSubmit={submit}>
        <p className={styles.intro}>{t.majlis.newIntro}</p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={titleId}>
            {t.majlis.roomName}
          </label>
          <input
            id={titleId}
            className={styles.input}
            value={title}
            maxLength={MAX_TITLE_CHARS}
            onChange={(event) => setTitle(event.target.value)}
            dir="auto"
            autoComplete="off"
            aria-describedby={`${titleId}-hint`}
          />
          <p id={`${titleId}-hint`} className={styles.hint}>
            {t.majlis.roomNameHint}
          </p>
        </div>
        <div className={styles.choice}>
          <p className={styles.label}>{t.majlis.stageLanguage}</p>
          <ChoiceGroup
            label={t.majlis.stageLanguage}
            options={languageOptions(t.majlis.arabicOnly, uiLang)}
            value={stageLang}
            onChange={setStageLang}
          />
        </div>
        {error !== null ? (
          <div className={styles.error}>
            <Banner tone="error">{t.majlis.startErrors[error]}</Banner>
          </div>
        ) : null}
        <div className={styles.submit}>
          <Button type="submit" variant="dark" block icon="mic" loading={busy} disabled={!hydrated}>
            {t.majlis.startButton}
          </Button>
        </div>
      </form>
      {rooms.length > 0 ? (
        <section className={styles.rooms} aria-label={t.majlis.yourRooms}>
          <ListGroup label={t.majlis.yourRooms}>
            {rooms.map((room) => (
              <ListRow
                key={room.roomId}
                icon="majlis"
                title={room.title?.trim() || t.majlis.roomWithCode.replace("{code}", room.code ?? "")}
                subtitle={t.majlis.startedAt.replace("{time}", timeFormat.format(new Date(room.createdAt)))}
                meta={room.code ?? undefined}
                href={hostPath(room.roomId)}
              />
            ))}
          </ListGroup>
        </section>
      ) : null}
    </main>
  );
}
