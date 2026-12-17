"use client";

import { Fragment } from "react";
import { SectionHeader } from "@/components/ui";
import { SOURCE_LINKS, SOURCE_NOTES, type SampleSource, sourceNoteAr } from "@/lib/clip/samples";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./CaptionsAbout.module.css";

type CaptionsAboutProps = {
  /** The model id the speech service reported for these captions. */
  modelId: string;
  /** "version 0" when the captions came from the general model. */
  versionZero?: boolean;
  /** The day the captions were saved, as YYYY-MM-DD. */
  savedOn?: string;
  /** The model that wrote the English lines, once known. */
  englishModel?: string | null;
  /** Where the speech comes from: the credit and licence are shown. */
  speech?: SampleSource;
};

/** A day such as 12 December 2026, in the app's language. */
export function formatDay(day: string, lang: "en" | "ar"): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-AE" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Which models wrote the captions and the English, when, and where the
 * speech comes from with its credit and licence links. In Arabic a source
 * note that has a machine translated Arabic shows it, with a note that says so.
 */
export function CaptionsAbout({ modelId, versionZero = false, savedOn, englishModel, speech }: CaptionsAboutProps) {
  const { t, lang } = useLanguage();
  const noteAr = speech && lang === "ar" ? sourceNoteAr(speech) : null;
  return (
    <section className={styles.about} aria-labelledby="captions-about">
      <SectionHeader id="captions-about" title={t.player.aboutCaptions} level={3} />
      <p className={styles.line}>
        {t.player.captionsBy}{" "}
        <code className={styles.code} data-testid="model-id" dir="ltr">
          {modelId}
        </code>
        {savedOn ? <> ({t.player.savedOn.replace("{date}", formatDay(savedOn, lang))})</> : null}
        {modelId === "stub" ? <> {t.player.stubNote}</> : null}
      </p>
      {versionZero ? <p className={styles.line}>{t.player.versionZero}</p> : null}
      {englishModel ? (
        <p className={styles.line}>
          {t.player.englishBy}{" "}
          <code className={styles.code} data-testid="translation-model" dir="ltr">
            {englishModel}
          </code>
        </p>
      ) : null}
      {speech ? (
        <p className={styles.credit} lang={noteAr ? "ar" : "en"} dir={noteAr ? "rtl" : "ltr"}>
          {noteAr ? `${noteAr} ${t.word.machineArabic}` : SOURCE_NOTES[speech]}
          {SOURCE_LINKS[speech].map((link) => (
            <Fragment key={link.href}>
              {" "}
              <a href={link.href} target="_blank" rel="noreferrer noopener">
                {link.label}
              </a>
              .
            </Fragment>
          ))}
        </p>
      ) : null}
    </section>
  );
}
