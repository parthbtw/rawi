"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, Toast } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { canShareFile, jsonFile, saveFile, shareFile } from "@/lib/study/files";
import type { Session } from "@/lib/study/session";
import { fill } from "@/lib/study/text";
import { answersFileName, makeAnswersFile } from "@/lib/study/transfer";
import styles from "./Study.module.css";

const TOAST_MS = 3200;

// Whether the share sheet takes files is only known in the browser, and it
// does not change while the page is open.
let shareSupport: boolean | null = null;
function shareSupported(): boolean {
  if (shareSupport === null) shareSupport = canShareFile(jsonFile({}, "answers.json"));
  return shareSupport;
}
const noChanges = () => () => undefined;

/**
 * Share and Save for the answers file of this phone. The file holds every
 * session kept here, with no names. Share opens the phone's share sheet;
 * Save downloads the file.
 */
export function AnswersActions({ sessions }: { sessions: readonly Session[] }) {
  const { t } = useLanguage();
  const [message, setMessage] = useState<string | null>(null);
  const canShare = useSyncExternalStore(noChanges, shareSupported, () => false);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [message]);

  const file = () => {
    const now = new Date();
    return jsonFile(makeAnswersFile(sessions, now.toISOString()), answersFileName(now));
  };

  const share = () => {
    const answers = file();
    void shareFile(answers, t.study.share).then((outcome) => {
      if (outcome === "shared") setMessage(t.study.sharedDone);
      if (outcome === "failed") setMessage(t.study.shareFailed);
    });
  };

  const save = () => {
    const answers = file();
    saveFile(answers);
    setMessage(fill(t.study.savedAs, { file: answers.name }));
  };

  return (
    <div className={styles.actions}>
      {canShare ? (
        <Button variant="dark" icon="share" block onClick={share} disabled={sessions.length === 0}>
          {t.study.share}
        </Button>
      ) : null}
      <Button variant={canShare ? "textDark" : "dark"} icon="download" block onClick={save} disabled={sessions.length === 0}>
        {t.study.save}
      </Button>
      <Toast open={message !== null}>{message}</Toast>
    </div>
  );
}
