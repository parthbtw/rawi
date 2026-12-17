"use client";

import { useState } from "react";
import { DragSheet, InfoRows } from "@/components/ui";
import { type Strings } from "@/i18n/strings.en";
import { useLanguage } from "@/i18n/LanguageProvider";
import { wordNote, wordTexts } from "@/lib/passport/arabic";
import type { PassportWord } from "@/lib/passport/groups";
import { visitRows } from "@/lib/passport/visitRows";
import styles from "./Passport.module.css";

type WordSheetProps = {
  /** The word to show, or undefined to keep the sheet closed. */
  word: PassportWord | undefined;
  onClose: () => void;
};

/**
 * A heard word in full: the word in large Arabic, how to say it, its
 * meaning and link to Al Dhafra, then where and when to meet it there. In
 * Arabic the meaning and link are the glossary's machine translated Arabic,
 * with a note that says so.
 */
export function WordSheet({ word: opened, onClose }: WordSheetProps) {
  const { t, lang, plural } = useLanguage();
  // The last word opened stays in the sheet while it slides away.
  const [last, setLast] = useState(opened);
  if (opened !== undefined && opened !== last) {
    setLast(opened);
  }
  const word = opened ?? last;
  const texts = word
    ? wordTexts({ id: word.id, explanation_en: word.explanation, al_dhafra_connection: word.connection }, lang)
    : null;
  const note = texts ? wordNote(texts.note, t) : null;
  return (
    <DragSheet open={opened !== undefined} onClose={onClose} label={word ? word.term : t.word.info}>
      {word && texts ? (
        <div className={styles.wordSheet}>
          <h2 className={`type-word ${styles.word}`} lang="ar" dir="rtl">
            {word.term}
          </h2>
          <InfoRows
            rows={[
              { label: t.word.howToSay, value: word.transliteration, valueLang: "en", copy: true },
              { label: t.word.meaning, value: texts.meaning, valueLang: texts.lang },
              { label: t.word.alDhafra, value: texts.connection, valueLang: texts.lang },
              ...visitRows(word.visit, t, lang),
            ]}
          />
          {note ? <p className={styles.note}>{note}</p> : null}
          {word.status === "needs_review" ? <p className={styles.note}>{t.word.checking}</p> : null}
          <p className={styles.heard}>{heardLine(word, t, lang, plural)}</p>
        </div>
      ) : null}
    </DragSheet>
  );
}

function heardLine(
  word: PassportWord,
  t: Strings,
  lang: "en" | "ar",
  plural: (forms: Strings["passport"]["heard"], n: number) => string,
): string {
  const date = new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-AE", {
    day: "numeric",
    month: "long",
  }).format(new Date(word.firstHeard));
  const places = new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(
    word.sources.map((source) => t.passport.sources[source]),
  );
  const parts = [plural(t.passport.heard, word.times), t.passport.firstHeard.replace("{date}", date)];
  if (places) parts.push(`${t.passport.heardIn} ${places}`);
  return parts.join(" · ");
}
