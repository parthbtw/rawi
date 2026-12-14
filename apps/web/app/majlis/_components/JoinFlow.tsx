"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChoiceGroup, CodeField, type CodeState, DragSheet, Icon, IconButton, Keypad, SheetHost } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { createMajlisApi, MajlisApiError } from "@/lib/majlis/client";
import { subscribeNothing } from "@/lib/majlis/clientOnly";
import { readerRecord, saveReader, startingLanguage } from "@/lib/majlis/device";
import { languageOptions } from "@/lib/majlis/display";
import { isRoomCode, joinPath } from "@/lib/majlis/joinLink";
import type { JoinResponse } from "@/lib/majlis/types";
import { ReaderRoom } from "./ReaderRoom";
import styles from "./JoinFlow.module.css";

const CODE_LENGTH = 6;
// The code turns solid for a moment before the captions open.
const RIGHT_PAUSE_MS = 450;

type JoinErrorKey = "not_found" | "room_full" | "rate_limited" | "majlis_unavailable" | "network" | "fallback";

function errorKey(error: unknown): JoinErrorKey {
  if (!(error instanceof MajlisApiError)) return "fallback";
  // A code that matches no open room: the join route answers 404
  // room_not_found.
  if (error.code === "room_not_found" || error.code === "not_found" || error.code === "invalid_request") {
    return "not_found";
  }
  if (error.code === "room_full" || error.code === "rate_limited" || error.code === "majlis_unavailable") {
    return error.code;
  }
  if (error.code === "network") return "network";
  return "fallback";
}

type Joined = { response: JoinResponse; lang: string; code: string };

function browserStartingLanguage(): string {
  return startingLanguage(window.navigator.language);
}

/**
 * Joining a room: pick a reading language, type the 6 digit code (or open
 * the QR code's link, which fills it in), and the captions open on the same
 * page. The address then holds the code, so a reload joins again as the
 * same phone.
 */
export function JoinFlow({ initialCode }: { initialCode: string | null }) {
  const { t, lang: uiLang } = useLanguage();
  const api = useMemo(() => createMajlisApi(), []);
  const autoJoin = initialCode !== null && isRoomCode(initialCode);
  const [code, setCode] = useState(autoJoin ? (initialCode as string) : "");
  const [state, setState] = useState<CodeState>(autoJoin ? "checking" : "typing");
  const [error, setError] = useState<JoinErrorKey | null>(null);
  // The reading language starts from this phone's last choice.
  const startLang = useSyncExternalStore(subscribeNothing, browserStartingLanguage, () => null);
  const [chosenLang, setChosenLang] = useState<string | null>(null);
  const lang = chosenLang ?? startLang ?? "en";
  const [joined, setJoined] = useState<Joined | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const busy = useRef(false);

  // Asks the server; the screen already shows that the code is checked.
  const request = useCallback(
    async (value: string, readingLang: string) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const response = await api.join({
          code: value,
          lang: readingLang,
          reader_id: readerRecord().readerId ?? undefined,
        });
        saveReader({ readerId: response.reader_id, lang: readingLang });
        setState("right");
        // A reload of this address joins the same room again.
        if (window.location.pathname !== joinPath(value)) {
          window.history.replaceState(window.history.state, "", joinPath(value));
        }
        window.setTimeout(() => setJoined({ response, lang: readingLang, code: value }), RIGHT_PAUSE_MS);
      } catch (failure) {
        const key = errorKey(failure);
        setError(key);
        setState(key === "not_found" ? "wrong" : "typing");
      } finally {
        busy.current = false;
      }
    },
    [api],
  );

  const join = (value: string) => {
    setState("checking");
    setError(null);
    void request(value, lang);
  };

  // A code in the address (from the QR code) joins at once.
  const started = useRef(false);
  useEffect(() => {
    if (!autoJoin || started.current) return;
    started.current = true;
    void request(initialCode as string, browserStartingLanguage());
  }, [autoJoin, initialCode, request]);

  const onDigit = (digit: string) => {
    if (state === "checking" || state === "right") return;
    const next = state === "wrong" ? digit : (code + digit).slice(0, CODE_LENGTH);
    setCode(next);
    if (state === "wrong") {
      setState("typing");
      setError(null);
    }
    if (next.length === CODE_LENGTH) join(next);
  };

  const onDelete = () => {
    if (state === "checking" || state === "right") return;
    setCode((value) => (state === "wrong" ? "" : value.slice(0, -1)));
    setState("typing");
    setError(null);
  };

  const onTyped = (value: string) => {
    if (state === "checking" || state === "right") return;
    setCode(value);
    setState("typing");
    setError(null);
    if (value.length === CODE_LENGTH) join(value);
  };

  const leave = useCallback(() => {
    setJoined(null);
    setCode("");
    setState("typing");
    setError(null);
    window.history.replaceState(window.history.state, "", "/majlis/join");
  }, []);

  if (joined !== null) {
    return (
      <ReaderRoom
        key={joined.response.room.id}
        api={api}
        join={joined.response}
        code={joined.code}
        lang={joined.lang}
        onLeave={leave}
      />
    );
  }

  const message =
    error !== null
      ? t.majlis.joinErrors[error]
      : state === "checking"
        ? t.majlis.checking
        : t.majlis.codeHint;

  return (
    <SheetHost>
      <main className={styles.screen}>
        <header className={styles.top}>
          <IconButton name="back" label={t.common.back} href="/majlis" />
          <h1 className={styles.title}>{t.majlis.joinTitle}</h1>
          <span className={styles.topSpacer} aria-hidden="true" />
        </header>

        <section className={styles.language} aria-label={t.majlis.readIn}>
          <p className={styles.label}>{t.majlis.readIn}</p>
          <ChoiceGroup
            label={t.majlis.readIn}
            options={languageOptions(t.majlis.arabicOnly, uiLang)}
            value={lang}
            onChange={setChosenLang}
          />
        </section>

        <div className={styles.code}>
          <CodeField
            value={code}
            length={CODE_LENGTH}
            state={state}
            label={t.majlis.codeLabel}
            message={message}
            onChange={onTyped}
          />
        </div>

        <div className={styles.keypad}>
          <Keypad
            onDigit={onDigit}
            onDelete={onDelete}
            disabled={state === "checking" || state === "right"}
            extraKey={{ label: t.majlis.scanQr, icon: <Icon name="qr" size={20} />, onPress: () => setScanOpen(true) }}
          />
        </div>
      </main>
      <DragSheet open={scanOpen} onClose={() => setScanOpen(false)} label={t.majlis.scanTitle}>
        <div className={styles.scan}>
          <span className={styles.scanIcon} aria-hidden="true">
            <Icon name="qr" size={28} />
          </span>
          <h2 className={styles.scanTitle}>{t.majlis.scanTitle}</h2>
          <p className={styles.scanText}>{t.majlis.scanText}</p>
        </div>
      </DragSheet>
    </SheetHost>
  );
}
