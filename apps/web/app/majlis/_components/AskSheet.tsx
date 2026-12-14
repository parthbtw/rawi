"use client";

import { type FormEvent, useId, useState } from "react";
import { Banner, Button } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { type MajlisApi, MajlisApiError } from "@/lib/majlis/client";
import { languageDir } from "@/lib/majlis/display";
import { MAX_QUESTION_CHARS } from "@/lib/majlis/limits";
import styles from "./AskSheet.module.css";

type Props = {
  api: Pick<MajlisApi, "ask">;
  roomId: string;
  readerId: string;
  // The phone's reading language: the question is written in it.
  lang: string;
  onSent: () => void;
};

type AskError = "reader_limit" | "room_limit" | "ended" | "fallback";

function askError(error: unknown): AskError {
  if (error instanceof MajlisApiError) {
    if (error.code === "reader_limit" || error.code === "room_limit" || error.code === "ended") return error.code;
  }
  return "fallback";
}

/** A visitor's question for the speaker: at most 200 characters. */
export function AskSheet({ api, roomId, readerId, lang, onSent }: Props) {
  const { t, plural } = useLanguage();
  const fieldId = useId();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<AskError | null>(null);
  const left = MAX_QUESTION_CHARS - [...text].length;
  const trimmed = text.trim();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (trimmed === "" || left < 0 || sending) return;
    setSending(true);
    setError(null);
    try {
      await api.ask(roomId, readerId, lang, trimmed);
      setText("");
      onSent();
    } catch (failure) {
      setError(askError(failure));
    } finally {
      setSending(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit}>
      <h2 className={styles.title}>{t.majlis.askTitle}</h2>
      <p className={styles.text}>{t.majlis.askText}</p>
      <label className={styles.label} htmlFor={fieldId}>
        {t.majlis.askLabel}
      </label>
      <textarea
        id={fieldId}
        className={styles.field}
        value={text}
        onChange={(event) => setText([...event.target.value].slice(0, MAX_QUESTION_CHARS).join(""))}
        rows={4}
        lang={lang}
        dir={languageDir(lang) === "rtl" ? "rtl" : "auto"}
        maxLength={MAX_QUESTION_CHARS * 2}
        aria-describedby={`${fieldId}-left`}
        data-no-drag
      />
      <p id={`${fieldId}-left`} className={styles.left} aria-live="polite">
        {plural(t.majlis.charsLeft, Math.max(0, left))}
      </p>
      {error !== null ? <Banner tone="error">{t.majlis.askErrors[error]}</Banner> : null}
      <Button type="submit" variant="dark" block loading={sending} disabled={trimmed === ""}>
        {t.majlis.send}
      </Button>
    </form>
  );
}
